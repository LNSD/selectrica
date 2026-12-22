#!/usr/bin/env node
// Launches one Android job per worktree at the same moment and records how long each took and what the host went
// through. It reads times from the commands' own output, so it measures any revision of the launcher unchanged.
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  type WriteStream,
  writeFileSync,
} from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Effect, Exit, Option, Schema } from 'effect';
import type { Phase } from './android-phases.ts';
import { runCommand } from './android-process.ts';
import { pressure } from './host-processes.ts';
import { RETRIES_LINE } from './launcher-channel.ts';
import { emulators, inventory, systemImage } from './trial-inventory.ts';

const MINUTE = 60_000;
const JOB_LIMIT = 60 * MINUTE;
const SAMPLE_MS = 2_000;
/** What the launcher from before the queue says to a caller it turns away. */
const SLOTS_BUSY = 'both emulator slots are busy';
/** A boot the launcher tried again on its own, in every revision of it. */
const BOOT_RETRY = /^booting emulator-\d+ \(attempt 2,/gm;

const decodeBuildRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ sha256: Schema.NonEmptyString })),
);

interface Step {
  readonly phase: Phase;
  readonly run: string;
  /** What a line of this step's output says about the phase the job is in from then on. */
  readonly marks?: ReadonlyArray<readonly [RegExp, Phase]>;
}

const booted: Step['marks'] = [
  [/^booting emulator-/, 'boot'],
  [/^emulator-\d+ is booted/, 'execution'],
];
const start: Step = { phase: 'waiting', run: 'just android-start', marks: booted };
const stop: Step = { phase: 'cleanup', run: 'just android-stop' };
const install = '. .android-target/target.env && just android-install "$ANDROID_SERIAL" release';

const SCENARIOS: Record<string, readonly Step[]> = {
  'start-stop': [start, stop],
  journey: [start, { phase: 'execution', run: 'just android-test home release' }, stop],
  profile: [
    start,
    { phase: 'execution', run: install },
    { phase: 'execution', run: 'just android-profile release' },
    stop,
  ],
  loop: [
    {
      phase: 'execution',
      run: 'just android-loop --once',
      marks: [
        [/^android-loop: android-target$/, 'waiting'],
        ...booted,
        [/^android-loop: (passed|failed|interrupted) /, 'cleanup'],
      ],
    },
  ],
};

const { values: options } = parseArgs({
  options: {
    job: { type: 'string', multiple: true, default: [] },
    repeats: { type: 'string', default: '1' },
    'retry-seconds': { type: 'string', default: '15' },
    label: { type: 'string', default: 'trial' },
    out: { type: 'string', default: '.android-target/trials' },
  },
});

function refuse(message: string): never {
  console.error(`android-trial: ${message}`);
  process.exit(2);
}

const positive = (name: string, value: string) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : refuse(`--${name} must be positive`);
};

const repeats = positive('repeats', options.repeats);
const retryMs = positive('retry-seconds', options['retry-seconds']) * 1000;
const jobs = options.job.map((job) => {
  const at = job.lastIndexOf('=');
  const worktree = resolve(job.slice(0, at));
  const scenario = job.slice(at + 1);
  if (at < 1 || !SCENARIOS[scenario]) {
    refuse(`--job is <worktree>=<${Object.keys(SCENARIOS).join('|')}>, not '${job}'`);
  }
  if (!existsSync(`${worktree}/justfile`)) refuse(`${worktree} is not a Selectrica worktree`);
  if (existsSync(`${worktree}/.android-target/target.env`)) {
    refuse(`${worktree} already has a target; run just android-stop there`);
  }
  return { worktree, scenario };
});
if (jobs.length === 0) refuse('pass at least one --job <worktree>=<scenario>');
if (new Set(jobs.map(({ worktree }) => worktree)).size !== jobs.length) {
  refuse('each job needs a worktree of its own');
}
// A report without its image can never be matched to another trial.
if (!systemImage())
  refuse('no x86_64 system image with a revision in ANDROID_HOME; use the Android shell');
const taking = new Set(jobs.map(({ worktree }) => worktree));

const shell = (command: string, worktree: string, onOutput?: (chunk: string) => void) =>
  runCommand('bash', ['-c', `{ ${command}; } 2>&1`], {
    timeoutMs: JOB_LIMIT,
    cwd: worktree,
    quiet: true,
    onOutput,
  });

/** Charges the time between two moments to the phase the job was in. */
const makePhaseClock = (startMs: number) => {
  const totals: Record<Phase, number> = { waiting: 0, boot: 0, execution: 0, cleanup: 0 };
  let current: { phase: Phase; since: number } = { phase: 'waiting', since: startMs };
  const enter = (phase: Phase, at = Date.now()) => {
    totals[current.phase] += at - current.since;
    current = { phase, since: at };
  };
  return { totals, enter, stop: (at: number) => enter(current.phase, at) };
};
type PhaseClock = ReturnType<typeof makePhaseClock>;

/** Follows a step's output line by line and moves the clock at the lines the step names. */
const followMarks = (step: Step, clock: PhaseClock) => {
  let pending = '';
  return (chunk: string) => {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) {
      const mark = step.marks?.find(([pattern]) => pattern.test(line));
      if (mark) clock.enter(mark[1]);
    }
  };
};

/** Runs one step, coming back after each refusal for lack of a slot, as a person or an agent would. */
const runStep = (
  step: Step,
  worktree: string,
  { clock, output, giveUpAt }: { clock: PhaseClock; output: WriteStream; giveUpAt: number },
) =>
  Effect.gen(function* () {
    let automatic = 0;
    for (let retries = 0; ; retries++) {
      clock.enter(step.phase);
      const follow = followMarks(step, clock);
      const { exitCode, stdout } = yield* shell(step.run, worktree, (chunk) => {
        output.write(chunk);
        follow(chunk);
      });
      const turnedAway = exitCode !== 0 && stdout.includes(SLOTS_BUSY);
      automatic += automaticRetries(stdout);
      if (!turnedAway || Date.now() >= giveUpAt) return { exitCode, retries, automatic };
      clock.enter('waiting');
      yield* Effect.sleep(retryMs);
    }
  });

/** The retries the commands made by themselves, apart from the times this trial came back after a refusal. */
const automaticRetries = (output: string) =>
  [...output.matchAll(BOOT_RETRY)].length +
  // This line counts a boot too, so boots are left out here.
  [...output.matchAll(RETRIES_LINE)]
    .flatMap(([, steps]) => steps.split(', '))
    .filter((step) => !step.startsWith('boot '))
    .reduce((sum, step) => sum + Number(step.split(' ')[1]), 0);

const readApkHash = (record: string) =>
  existsSync(record)
    ? Option.getOrElse(decodeBuildRecord(readFileSync(record, 'utf8')), () => ({
        sha256: 'unreadable build record',
      })).sha256
    : null;

const runJob = (job: (typeof jobs)[number], log: string) =>
  Effect.gen(function* () {
    const submitted = Date.now();
    const clock = makePhaseClock(submitted);
    const output = createWriteStream(log);
    const attempt = { clock, output, giveUpAt: submitted + JOB_LIMIT };
    let retries = 0;
    let automatic = 0;
    let failure: { step: string; exitCode: number } | undefined;
    for (const step of SCENARIOS[job.scenario]) {
      // Once a step failed, only the cleanup still runs.
      if (failure && step.phase !== 'cleanup') continue;
      const result = yield* runStep(step, job.worktree, attempt);
      retries += result.retries;
      automatic += result.automatic;
      if (result.exitCode !== 0) failure ??= { step: step.run, exitCode: result.exitCode };
    }
    const ended = Date.now();
    clock.stop(ended);
    output.end();
    const git = yield* shell('git rev-parse HEAD; git status --porcelain', job.worktree);
    const [revision, ...changes] = git.stdout.trim().split('\n');
    const record = `${job.worktree}/dist/android/selectrica-release.json`;
    return {
      ...job,
      revision,
      dirty: changes.length > 0,
      apkSha256: readApkHash(record),
      submittedAt: new Date(submitted).toISOString(),
      completionMs: ended - submitted,
      phasesMs: clock.totals,
      retries,
      automaticRetries: automatic,
      outcome: failure ? 'failed' : 'passed',
      ...(failure ? { failure } : {}),
      log,
    };
  }).pipe(
    // An interrupted trial leaves no emulator behind.
    Effect.onInterrupt(() => shell('just android-stop', job.worktree)),
  );

const isOutside = ({ worktree }: { worktree: string }) => !taking.has(worktree);

const runTrial = (id: string, directory: string) =>
  Effect.gen(function* () {
    const before = inventory();
    const outside = new Map(before.emulators.filter(isOutside).map((entry) => [entry.pid, entry]));
    const samples: Array<{ at: number; cpu: number; memory: number; io: number }> = [];
    const sample = Effect.sync(() => {
      const { cpu, memory, io } = pressure();
      samples.push({ at: Date.now(), cpu: cpu.avg10, memory: memory.avg10, io: io.avg10 });
      for (const entry of emulators().filter(isOutside)) outside.set(entry.pid, entry);
    });
    const from = { at: Date.now(), pressure: pressure() };
    const sampling = yield* Effect.forkChild(
      Effect.forever(Effect.andThen(sample, Effect.sleep(SAMPLE_MS))),
    );
    const results = yield* Effect.all(
      jobs.map((job, index) => runJob(job, `${directory}/${id}-job${index + 1}.log`)),
      { concurrency: 'unbounded' },
    );
    const elapsedMs = Date.now() - from.at;
    const until = pressure();
    yield* sample;
    sampling.interruptUnsafe();
    const after = inventory();

    // Two readings of the kernel's running total give the exact stalled share of the trial.
    const stalled = Object.fromEntries(
      (['cpu', 'memory', 'io'] as const).map((resource) => [
        resource,
        {
          averagePercent:
            (until[resource].totalUs - from.pressure[resource].totalUs) / (elapsedMs * 10),
          peakAvg10: Math.max(...samples.map((entry) => entry[resource])),
        },
      ]),
    );
    const trial = {
      id,
      label: options.label,
      concurrency: jobs.length,
      // Emulators the trial did not start. Such a trial is never mixed with clean ones.
      clean: outside.size === 0,
      unmanaged: [...outside.values()],
      elapsedMs,
      jobsPerHour:
        (results.filter(({ outcome }) => outcome === 'passed').length * 3_600_000) / elapsedMs,
      pressure: stalled,
      jobs: results,
      leftBehind: {
        emulators: after.emulators.filter((entry) => taking.has(entry.worktree)),
        portLocks: after.portLocks.filter((entry) => taking.has(entry.worktree)),
        slots: after.slots.filter(({ worktree }) => worktree !== null && taking.has(worktree)),
        avdCopies: [...taking].filter((worktree) => existsSync(`${worktree}/.android-target/avd`)),
      },
      before,
      after,
      samples,
    };
    writeFileSync(`${directory}/${id}.json`, `${JSON.stringify(trial, null, 2)}\n`);
    return trial;
  });

const seconds = (ms: number) => (ms / 1000).toFixed(1);

const directory = resolve(options.out);
mkdirSync(directory, { recursive: true });
const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => controller.abort());

const stamp = new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15);
const all = Effect.gen(function* () {
  for (let repeat = 1; repeat <= repeats; repeat++) {
    const id = `${options.label}-${stamp}-${repeat}`;
    const trial = yield* runTrial(id, directory);
    const { cpu, memory, io } = trial.pressure;
    console.log(
      `${id}: ${trial.clean ? 'clean' : `beside ${trial.unmanaged.length} unmanaged emulators`}, ` +
        `${seconds(trial.elapsedMs)} s, stalled cpu ${cpu.averagePercent.toFixed(1)}% ` +
        `memory ${memory.averagePercent.toFixed(1)}% io ${io.averagePercent.toFixed(1)}%`,
    );
    for (const job of trial.jobs) {
      const { waiting, boot, execution, cleanup } = job.phasesMs;
      console.log(
        `  ${basename(resolve(job.worktree, '..'))}/${basename(job.worktree)} ${job.scenario} ${job.outcome}: ` +
          `${seconds(job.completionMs)} s (waiting ${seconds(waiting)}, boot ${seconds(boot)}, ` +
          `execution ${seconds(execution)}, cleanup ${seconds(cleanup)}), ${job.retries} retries, ${job.automaticRetries} automatic` +
          (job.failure ? `; failed at ${job.failure.step} (exit ${job.failure.exitCode})` : ''),
      );
    }
    const { emulators: left, portLocks, slots } = trial.leftBehind;
    if (left.length + portLocks.length + slots.length > 0) {
      console.log(`  left behind: ${JSON.stringify({ emulators: left, portLocks, slots })}`);
    }
  }
});

const exit = await Effect.runPromiseExit(all, { signal: controller.signal });
if (controller.signal.aborted) process.exit(130);
if (Exit.isFailure(exit)) {
  console.error(exit.cause);
  process.exit(1);
}
console.log(`trials: ${directory}`);
