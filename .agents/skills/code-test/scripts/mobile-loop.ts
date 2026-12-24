#!/usr/bin/env node
// Watch by default. Both --once and --changed stop after one pass.
// The latest result is written to .expo/mobile-loop/latest.json.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import {
  beginCheck,
  candidateChanged,
  recordPass,
  verificationCandidate,
} from '@selectrica/android-runner/verification';
import { GATES, superseded, watchAndRun } from './loop.ts';

type Status = 'running' | 'passed' | 'failed' | 'superseded';

interface Step {
  step: string;
  files?: string[];
  reused?: string;
  exitCode: number;
  durationMs: number;
}

// The contract of .expo/mobile-loop/latest.json.
interface Report {
  status: Status;
  started: number;
  revision?: string;
  steps: Step[];
  // The screen tests run in the React Native test renderer; nothing here touches a device.
  renderer: Status | 'pending' | 'not run';
  device: 'unverified';
  durationMs?: number;
  firstFailure?: Step;
}

const OUTPUT = '.expo/mobile-loop';
const { values } = parseArgs({
  options: {
    once: { type: 'boolean' },
    changed: { type: 'boolean' },
    recheck: { type: 'boolean' },
  },
});
if (values.once && values.changed) {
  console.error('Use either --once or --changed.');
  process.exit(2);
}
const once = Boolean(values.once || values.changed);

function listAffectedTests(): Map<string, string[]> | undefined {
  // Deleted imports and shared inputs may have no edge in the current module graph.
  const status = execFileSync('git', ['status', '--porcelain', '-z', '--no-renames', '-uall'], {
    encoding: 'utf8',
  });
  for (const entry of status.split('\0')) {
    if (!entry) continue;
    const path = entry.slice(3);
    if (
      entry.slice(0, 2).includes('D') ||
      !/^(src|test)\/.*\.tsx?$/.test(path) ||
      path.endsWith('.setup.ts')
    ) {
      return undefined;
    }
  }

  const output = execFileSync('just', ['_list-changed-tests'], { encoding: 'utf8' });
  const tests: unknown = JSON.parse(output);
  if (!Array.isArray(tests)) return undefined;
  if (tests.length === 0) return undefined;
  const logic: string[] = [];
  const mobile: string[] = [];
  for (const test of tests) {
    if (typeof test?.file !== 'string' || !isAbsolute(test.file)) return undefined;
    if (test.projectName === 'logic') logic.push(test.file);
    else if (test.projectName === 'mobile') mobile.push(test.file);
    else return undefined;
  }
  return new Map([
    ['test', logic],
    ['test-mobile', mobile],
  ]);
}

function runStep(step: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn('just', [step, ...args], { stdio: 'inherit' });
    child.on('error', (error) => {
      console.error(error);
      // The shell's exit code for a command that could not be started.
      resolve(127);
    });
    // A step killed by a signal has no exit code; report it as a failure.
    child.on('close', (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  });
}

function report(result: Report): void {
  writeFileSync(`${OUTPUT}/latest.json`, `${JSON.stringify(result, null, 2)}\n`);
}

async function iterate(): Promise<number> {
  const started = Date.now();
  const steps: Step[] = [];
  const candidate = values.changed ? undefined : verificationCandidate(values);
  const result: Report = {
    status: 'running',
    started,
    revision: candidate?.revision,
    steps,
    renderer: 'pending',
    device: 'unverified',
  };
  report(result);
  let selected: Map<string, string[]> | undefined;
  for (const step of GATES) {
    const before = Date.now();
    if (values.changed && step === 'test') {
      try {
        selected = listAffectedTests();
      } catch (error) {
        console.error('Could not select affected tests.', error);
      }
      if (!selected) console.log('mobile-loop: running both suites in full.');
    }
    const files = selected?.get(step);
    if (files?.length === 0) continue;
    const check = beginCheck(candidate, step);
    if (check.kind === 'reused') {
      steps.push({ step, reused: check.detail, exitCode: 0, durationMs: Date.now() - before });
      continue;
    }
    const exitCode = await runStep(step, files ? ['--maxWorkers=2', ...files] : []);
    steps.push({ step, files, exitCode, durationMs: Date.now() - before });
    if (exitCode !== 0 || superseded()) break;
    recordPass(check);
  }
  const failed = steps.find((s) => s.exitCode !== 0);
  result.status = failed
    ? 'failed'
    : superseded() || candidateChanged(candidate)
      ? 'superseded'
      : 'passed';
  result.renderer = steps.some((s) => s.step === 'test-mobile') ? result.status : 'not run';
  result.durationMs = Date.now() - started;
  if (failed) result.firstFailure = failed;
  report(result);
  const where = failed
    ? ` at ${failed.step} (exit ${failed.exitCode}, ${failed.durationMs} ms)`
    : '';
  console.log(
    `mobile-loop: ${result.status}${where} in ${result.durationMs} ms. Renderer ${result.renderer}; device unverified.`,
  );
  return failed ? failed.exitCode : result.status === 'passed' ? 0 : 1;
}

mkdirSync(OUTPUT, { recursive: true });
watchAndRun(iterate, once, (exitCode) => {
  if (once) process.exit(exitCode);
});
