#!/usr/bin/env node
// Runs the gates, then the app on this worktree's Android target: acquire the target, build or
// reuse the APK of this source, install it and run a Maestro journey. Once with --once, again on
// every save otherwise. Each pass writes a summary to .android-target/loop/ (see the android-loop skill).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { GATES, superseded, watchAndRun } from './loop.ts';

type Outcome = 'passed' | 'failed' | 'reused' | 'timeout';

interface Step {
  step: string;
  outcome: Outcome;
  exitCode: number;
  durationMs: number;
  detail?: string;
  /** The journey's evidence directory, on an android-test step. */
  evidence?: string;
}

// The contract of the summary file; the android-loop skill documents it.
interface Summary {
  status: 'running' | 'passed' | 'failed' | 'superseded' | 'interrupted';
  startedAt: string;
  durationMs?: number;
  revision: string;
  dirty: boolean;
  sourceFingerprint: string;
  flow: string;
  mode: string;
  target?: { serial: string; kind: string; ownedByLoop: boolean };
  artifacts: { apk?: string; buildRecord?: string; evidence?: string; profile?: string };
  steps: Step[];
  skipped: string[];
  firstFailure?: Step;
}

const { values: options } = parseArgs({
  options: {
    once: { type: 'boolean', default: false },
    flow: { type: 'string', default: 'home' },
    mode: { type: 'string', default: 'release' },
    serial: { type: 'string', default: '' },
    profile: { type: 'boolean', default: false },
    'keep-target': { type: 'boolean', default: false },
  },
});
if (options.mode !== 'release' && options.mode !== 'debug') {
  console.error(`android-loop: --mode must be release or debug, not '${options.mode}'`);
  process.exit(2);
}

const TARGET_ENV = '.android-target/target.env';
const OUTPUT = '.android-target/loop';
// Upper bounds per step, so a hung tool fails the pass instead of holding it forever.
// android-start and android-test bound themselves (ANDROID_BOOT_TIMEOUT, ANDROID_TEST_TIMEOUT).
const TIMEOUT_MS: Record<string, number> = {
  gate: 10 * 60_000,
  'android-build': 30 * 60_000,
  'android-profile': 10 * 60_000,
};
// The appearances the catalogue journey is recorded in, in order (android-appearance).
const CATALOGUE_PASSES = ['light', 'dark', 'text-scale-2', 'high-contrast'];
// A pass scrolls every section, at text scale 2 well past android-test's default 300 s on a busy host.
const CATALOGUE_TIMEOUT_S = '900';
// CI runs these; the loop leaves them out to keep a pass short.
const NOT_RUN = ['check-deps (CI only)', 'check-docs (CI only)', 'export (CI only)'];

let ownedTarget = false;
// Set by Ctrl-C; the pass then records itself as interrupted.
let interrupted = false;
// The one android-stop of this process, shared by every exit path.
let release: Promise<void> | undefined;

interface Run {
  exitCode: number;
  stdout: string;
  timedOut: boolean;
}

function just(args: string[], timeoutMs?: number, env?: Record<string, string>): Promise<Run> {
  return new Promise((resolve) => {
    const child = spawn('just', args, {
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, ...env },
    });
    let stdout = '';
    let timedOut = false;
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk;
      process.stdout.write(chunk);
    });
    const timeout =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
          }, timeoutMs);
    child.on('error', (error) => {
      console.error(error);
      // The shell's exit code for a command that could not be started.
      resolve({ exitCode: 127, stdout, timedOut });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timeout);
      // A step killed by a signal has no exit code; report it as a failure.
      resolve({ exitCode: code ?? (signal ? 128 : 1), stdout, timedOut });
    });
  });
}

// Throws with the command's stderr, so a pass never records an empty revision or fingerprint.
function output(command: string, args: string[]): string {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

function readTargetEnv(): Record<string, string> | undefined {
  if (!existsSync(TARGET_ENV)) return undefined;
  const values: Record<string, string> = {};
  for (const line of readFileSync(TARGET_ENV, 'utf8').split('\n')) {
    const match = /^export (\w+)=(.*)$/.exec(line);
    // printf %q leaves paths and serials without spaces unquoted.
    if (match) values[match[1]] = match[2];
  }
  return values;
}

function readRecord(path: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

type StepResult = { exitCode: number; outcome?: Outcome; detail?: string; evidence?: string };

// Reuses this worktree's ready target, refuses one other than --serial, and otherwise starts
// one, which the loop then owns and stops when it exits.
async function acquireTarget(wanted: string): Promise<StepResult & { owned: boolean }> {
  const current = readTargetEnv();
  if (current && wanted && current.ANDROID_SERIAL !== wanted) {
    return {
      exitCode: 3,
      detail: `this worktree has ${current.ANDROID_SERIAL}; run: just android-stop`,
      owned: false,
    };
  }
  if (current && (await just(['android-status'])).exitCode === 0) {
    return { exitCode: 0, outcome: 'reused', detail: current.ANDROID_SERIAL, owned: false };
  }
  // android-start cleans up an emulator that died, and refuses a selected device that is not ready.
  const start = await just(wanted ? ['android-start', wanted] : ['android-start']);
  if (start.exitCode !== 0) {
    return { exitCode: 3, detail: 'android-start failed; see above', owned: false };
  }
  return { exitCode: 0, detail: readTargetEnv()?.ANDROID_SERIAL, owned: true };
}

async function pass(): Promise<number> {
  const started = Date.now();
  let source: { revision: string; dirty: boolean; sourceFingerprint: string };
  try {
    source = {
      revision: output('git', ['rev-parse', 'HEAD']),
      dirty: output('git', ['status', '--porcelain']) !== '',
      sourceFingerprint: output('just', ['android-source-fingerprint']),
    };
  } catch {
    console.error('android-loop: could not identify the source; see above');
    return 1;
  }
  const summary: Summary = {
    status: 'running',
    startedAt: new Date(started).toISOString(),
    ...source,
    flow: options.flow,
    mode: options.mode,
    artifacts: {},
    steps: [],
    skipped: [...NOT_RUN],
  };
  if (!options.profile) summary.skipped.push('android-profile (not requested; pass --profile)');
  // 2026-12-18T17:31:40.123Z becomes 20261218T173140Z.
  const stamp = summary.startedAt.replace(/[-:]/g, '').replace(/\..*/, 'Z');
  const file = `${OUTPUT}/${stamp}-${summary.revision.slice(0, 12)}.json`;
  const write = () => {
    const text = `${JSON.stringify(summary, null, 2)}\n`;
    writeFileSync(file, text);
    writeFileSync(`${OUTPUT}/latest.json`, text);
  };
  write();

  // Each step runs only when every step before it passed and no save superseded the pass.
  const step = async (name: string, body: () => Promise<StepResult>): Promise<boolean> => {
    if (summary.firstFailure || superseded()) {
      summary.skipped.push(
        `${name} (${superseded() ? 'superseded by a save' : 'an earlier step failed'})`,
      );
      return false;
    }
    console.log(`android-loop: ${name}`);
    const before = Date.now();
    const result = await body();
    const outcome = result.outcome ?? (result.exitCode === 0 ? 'passed' : 'failed');
    const entry: Step = {
      step: name,
      outcome,
      exitCode: result.exitCode,
      durationMs: Date.now() - before,
    };
    if (result.detail) entry.detail = result.detail;
    if (result.evidence) entry.evidence = result.evidence;
    summary.steps.push(entry);
    if (result.exitCode !== 0) summary.firstFailure = entry;
    write();
    return result.exitCode === 0;
  };
  const timed = (run: Run) => ({
    exitCode: run.exitCode,
    outcome: run.timedOut ? ('timeout' as const) : undefined,
  });

  for (const gate of GATES)
    await step(gate, async () => timed(await just([gate], TIMEOUT_MS.gate)));

  await step('android-target', async () => {
    const result = await acquireTarget(options.serial);
    if (result.owned) ownedTarget = true;
    return result;
  });
  const target = readTargetEnv();
  if (target && summary.steps.some((s) => s.step === 'android-target' && s.exitCode === 0)) {
    summary.target = {
      serial: target.ANDROID_SERIAL,
      kind: target.ANDROID_TARGET_KIND,
      ownedByLoop: ownedTarget,
    };
  }

  const recordPath = `dist/android/selectrica-${options.mode}.json`;
  // The emulator runs x86_64; a physical device gets arm64-v8a. One ABI halves the native compile.
  const abi = summary.target?.kind === 'device' ? 'arm64-v8a' : 'x86_64';
  // The digest a current build's record carries: the source for release, the native inputs for debug.
  let fingerprint: string | undefined;
  await step('android-build', async () => {
    // Reuse the APK only when its record names this exact fingerprint and ABI and holds the catalogue and the trace;
    // android-test re-checks its digest. The loop's build opens the design system's catalogue, so the catalogue
    // journey needs no hand edit, and writes the app's trace, which android-test keeps in each journey's evidence.
    const record = readRecord(recordPath);
    try {
      fingerprint = output('just', ['android-fingerprint', options.mode, abi]);
    } catch {
      return { exitCode: 1, detail: 'could not compute the build fingerprint; see above' };
    }
    if (
      record?.fingerprint === fingerprint &&
      record.abi === abi &&
      record.catalogue === true &&
      record.trace === true &&
      existsSync(String(record.apk))
    ) {
      return { exitCode: 0, outcome: 'reused', detail: `built from ${record.revision}` };
    }
    return timed(
      await just(['android-build', options.mode, abi], TIMEOUT_MS['android-build'], {
        EXPO_PUBLIC_CATALOGUE: '1',
        EXPO_PUBLIC_TRACE: '1',
      }),
    );
  });
  // Only a build this pass made or checked: a skipped build step names no artifact.
  const built = summary.steps.some((s) => s.step === 'android-build' && s.exitCode === 0);
  const record = built ? readRecord(recordPath) : undefined;
  if (fingerprint !== undefined && record?.fingerprint === fingerprint) {
    summary.artifacts.apk = String(record.apk);
    summary.artifacts.buildRecord = recordPath;
  }

  const journey = async (env?: Record<string, string>): Promise<StepResult> => {
    const test = await just(['android-test', options.flow, options.mode], undefined, env);
    const evidence = /^evidence: (.+)$/m.exec(test.stdout)?.[1];
    if (evidence) summary.artifacts.evidence = evidence;
    const outcome = evidence ? readRecord(`${evidence}/summary.json`)?.outcome : undefined;
    return {
      exitCode: test.exitCode,
      outcome: outcome === 'timeout' ? 'timeout' : undefined,
      detail: typeof outcome === 'string' ? outcome : undefined,
      evidence,
    };
  };
  if (options.flow === 'catalogue') {
    // One pass per appearance, each set on the target before it runs; the phone's defaults come back after.
    for (const appearance of CATALOGUE_PASSES) {
      await step(`android-appearance ${appearance}`, async () =>
        timed(await just(['android-appearance', appearance])),
      );
      await step(`android-test catalogue ${appearance}`, () =>
        journey({ ANDROID_TEST_PASS: appearance, ANDROID_TEST_TIMEOUT: CATALOGUE_TIMEOUT_S }),
      );
    }
    // Outside step(), so it runs after a failed pass too; a target left in another appearance is reported.
    if (summary.steps.some((s) => s.step.startsWith('android-appearance'))) {
      const restored = await just(['android-appearance', 'default']);
      if (restored.exitCode !== 0) {
        summary.skipped.push(
          'android-appearance default (failed: the target keeps its last appearance)',
        );
        console.error('android-loop: could not restore the default appearance on the target');
      }
    }
  } else {
    await step(`android-test ${options.flow}`, () => journey());
  }

  if (options.profile) {
    await step('android-profile', async () => {
      const profile = await just(['android-profile', options.mode], TIMEOUT_MS['android-profile']);
      const report = /^report: (\S+)/m.exec(profile.stdout);
      if (report) summary.artifacts.profile = report[1];
      return timed(profile);
    });
  }

  const failed = summary.firstFailure;
  // Ctrl-C reaches the steps too, so a step that failed after it is no result of its own.
  if (interrupted) summary.status = 'interrupted';
  else if (failed) summary.status = 'failed';
  else if (superseded()) summary.status = 'superseded';
  else summary.status = 'passed';
  summary.durationMs = Date.now() - started;
  write();
  const where = failed ? ` at ${failed.step} (${failed.detail ?? `exit ${failed.exitCode}`})` : '';
  console.log(
    `android-loop: ${summary.status}${where} in ${summary.durationMs} ms; summary: ${file}`,
  );
  return failed ? failed.exitCode : 0;
}

// Stops the target the loop owns, once, however many exit paths ask for it.
function releaseTarget(): Promise<void> {
  release ??=
    ownedTarget && !options['keep-target']
      ? just(['android-stop']).then(() => {})
      : Promise.resolve();
  return release;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    // Children share the terminal's process group, so they receive the signal too.
    interrupted = true;
    await releaseTarget();
    process.exit(130);
  });
}

mkdirSync(OUTPUT, { recursive: true });
watchAndRun(pass, options.once, async (exitCode) => {
  // After Ctrl-C the signal handler releases the target and exits 130.
  if (interrupted) return;
  if (options.once) {
    await releaseTarget();
    process.exit(exitCode);
  }
  console.log('android-loop: waiting for a save; Ctrl-C stops the loop and its emulator');
});
