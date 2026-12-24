// The Metro that serves the installed debug build its JavaScript, for the whole device run. The global setup starts it,
// so this file cannot use what only a test has, such as the helpers in `screen.ts`.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ProvidedDevice } from '@selectrica/android-runner/device';

const startTimeoutMs = 120_000;

const adb = (serial: string, args: ReadonlyArray<string>) =>
  execFileSync('adb', ['-s', serial, ...args], { timeout: 30_000, killSignal: 'SIGKILL' });

const hasEnded = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

const end = async (child: ChildProcess) => {
  if (hasEnded(child)) return;
  const exited = once(child, 'exit');
  const force = setTimeout(() => child.kill('SIGKILL'), 5000);
  try {
    child.kill();
    await exited;
  } finally {
    clearTimeout(force);
  }
};

/** Waits until Metro answers, then bundles once, so the app's first launch does not wait on the bundler. */
const waitUntilServing = async (metro: ChildProcess, address: string) => {
  const deadline = AbortSignal.timeout(startTimeoutMs);
  while (true) {
    // Checked first: another process on the port could answer in the place of a Metro that has ended.
    if (hasEnded(metro)) throw new Error('Metro ended while starting');
    const status = await fetch(`${address}/status`, { signal: deadline }).then(
      (response) => response.text(),
      () => '',
    );
    if (status.includes('packager-status:running')) break;
    if (deadline.aborted) throw new Error(`Metro did not start in ${startTimeoutMs / 1000}s`);
    await sleep(1000);
  }
  const bundle = await fetch(`${address}/index.bundle?platform=android&dev=true`, {
    signal: AbortSignal.timeout(180_000),
  });
  const body = await bundle.text();
  if (!bundle.ok) throw new Error(`Metro could not bundle the app: ${body.slice(0, 1000)}`);
};

/** Starts Metro and ties the device's localhost:8081 to it. Its output is kept in `metro.log`. Returns what stops it. */
export const startMetro = async ({ serial, metroPort, evidence }: ProvidedDevice) => {
  const logFile = join(evidence, 'metro.log');
  const log = openSync(logFile, 'w');
  // In this run's process group, which ends with the lease even when no teardown runs. `pnpm exec` would leave it.
  // EXPO_PUBLIC_STILL_BUSY_RING holds the busy ring still, as the screen cannot be read while something moves.
  const metro = spawn('node_modules/.bin/expo', ['start', '--port', metroPort, '--clear'], {
    stdio: ['ignore', log, log],
    env: { ...process.env, CI: '1', RCT_METRO_PORT: metroPort, EXPO_PUBLIC_STILL_BUSY_RING: '1' },
  });
  closeSync(log);
  let reversed = false;
  const stop = async () => {
    try {
      await end(metro);
    } finally {
      if (reversed) adb(serial, ['reverse', '--remove', 'tcp:8081']);
    }
  };
  try {
    await once(metro, 'spawn');
    adb(serial, ['reverse', 'tcp:8081', `tcp:${metroPort}`]);
    reversed = true;
    await waitUntilServing(metro, `http://localhost:${metroPort}`);
  } catch (error) {
    // A Metro that never spawned has no process to end.
    if (metro.pid !== undefined) await stop();
    throw new Error(`${(error as Error).message}; read ${logFile}`, { cause: error });
  }
  return stop;
};
