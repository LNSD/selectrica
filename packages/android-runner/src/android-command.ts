#!/usr/bin/env node
// Runs one Android command and records it with the shared daemon. This file imports nothing outside
// Node but types: when the client cannot even load, the launcher still runs. It can do everything but start an
// emulator or use a device, which take the daemon.
import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import type { Duplex } from 'node:stream';
import type { RUN_GRACE_MS as RunGrace } from './android-process.ts';
import type { RequestTools } from './android-request.ts';
import type { Command } from './runner-protocol.ts';

interface Launcher {
  readonly argv: readonly [string, ...string[]];
  /** A run on a device gets a process group of its own, which ends with its lease. */
  readonly isRun: boolean;
}

const LAUNCHERS = {
  start: { argv: ['just', '_android-target', 'start'], isRun: false },
  status: { argv: ['just', '_android-target', 'status'], isRun: false },
  stop: { argv: ['just', '_android-target', 'stop'], isRun: false },
  loop: { argv: ['node', '.agents/skills/code-test/scripts/android-loop.ts'], isRun: false },
  test: { argv: ['just', '_android-test'], isRun: true },
  profile: { argv: ['just', '_android-profile'], isRun: true },
  trace: { argv: ['just', '_android-trace'], isRun: true },
} satisfies Partial<Record<Command, Launcher>>;
type Launched = keyof typeof LAUNCHERS;

/** Repeats RUN_GRACE_MS of android-process.ts, which cannot be imported here. The type keeps the two equal. */
const RUN_GRACE_MS: typeof RunGrace = 30_000;

const isCommand = (name: string): name is Launched => Object.hasOwn(LAUNCHERS, name);

const [name = '', ...args] = process.argv.slice(2);
if (!isCommand(name)) {
  console.error(`android-command: unknown command '${name}'`);
  process.exit(2);
}
const { argv, isRun } = LAUNCHERS[name];
const [program, ...fixed] = argv;

let launched: Promise<number> | undefined;
let group: number | undefined;

/** A terminal does not reach a run's group, so its signals are passed on, and the run is not waited for forever. */
function passOn(signal: NodeJS.Signals) {
  if (group === undefined) return;
  const leader = group;
  const send = (sent: NodeJS.Signals) => {
    try {
      process.kill(-leader, sent);
    } catch {
      // It has ended.
    }
  };
  send(signal);
  setTimeout(() => send('SIGKILL'), RUN_GRACE_MS).unref();
}

// At most one launch, whatever the client does before or after it.
const run = (env: Record<string, string>, tools?: RequestTools) => {
  launched ??= new Promise((resolve) => {
    // Only a target's launcher talks to its client. The loop runs commands that each have their own.
    const talks = tools !== undefined && name !== 'loop';
    const child = spawn(program, [...fixed, ...args], {
      detached: isRun,
      stdio: [
        isRun ? 'ignore' : 'inherit',
        'inherit',
        'inherit',
        ...(talks ? (['pipe'] as const) : []),
      ],
      env: { ...process.env, ...env, ANDROID_LEASE_CHANNEL: talks ? '3' : '' },
    });
    if (isRun) group = child.pid;
    const channel = child.stdio[3];
    // The channel is a socket, which Node types as either of its directions.
    if (channel && 'write' in channel && 'read' in channel) tools?.serve(channel as Duplex);
    // A terminal signals the whole group, so the launcher already has these: wait for its cleanup.
    for (const signal of ['SIGINT', 'SIGQUIT', 'SIGHUP'] as const) {
      process.on(signal, () => passOn(signal));
    }
    // This one is usually sent to a single process.
    process.on('SIGTERM', () => (isRun ? passOn('SIGTERM') : child.kill('SIGTERM')));
    child.once('error', (error) => {
      console.error(error);
      resolve(127);
    });
    child.once('exit', (code, signal) => {
      resolve(code ?? 128 + (signal ? constants.signals[signal] : 0));
    });
  });
  return launched;
};

try {
  const { recordRequest } = await import('./android-request.ts');
  await recordRequest(name, {
    run,
    group: () => group,
    needsLease: isRun || (name === 'start' && args.join('') === ''),
  });
} catch (error) {
  console.error(`android-runner: this run is not recorded: ${String(error)}`);
}
process.exit(await run({}));
