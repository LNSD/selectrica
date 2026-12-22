#!/usr/bin/env node
// Runs one Android command and records it with the shared daemon. This file imports nothing outside
// Node but types: when the client cannot even load, the launcher still runs. It can do everything but start an
// emulator, which takes a lease.
import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import type { Duplex } from 'node:stream';
import type { Command } from './runner-protocol.ts';

const LAUNCHERS = {
  start: ['just', '_android-target', 'start'],
  status: ['just', '_android-target', 'status'],
  stop: ['just', '_android-target', 'stop'],
  loop: ['node', '.agents/skills/code-test/scripts/android-loop.ts'],
} satisfies Record<Command, readonly string[]>;

const isCommand = (name: string): name is Command => Object.hasOwn(LAUNCHERS, name);

const [name = '', ...args] = process.argv.slice(2);
if (!isCommand(name)) {
  console.error(`android-command: unknown command '${name}'`);
  process.exit(2);
}
const [program, ...fixed] = LAUNCHERS[name];

let launched: Promise<number> | undefined;

// At most one launch, whatever the client does before or after it.
const run = (env: Record<string, string>, serve?: (channel: Duplex) => void) => {
  launched ??= new Promise((resolve) => {
    // Only a target's launcher talks to its client. The loop runs commands that each have their own.
    const talks = serve !== undefined && name !== 'loop';
    const child = spawn(program, [...fixed, ...args], {
      stdio: ['inherit', 'inherit', 'inherit', ...(talks ? (['pipe'] as const) : [])],
      env: { ...process.env, ...env, ANDROID_LEASE_CHANNEL: talks ? '3' : '' },
    });
    const channel = child.stdio[3];
    // The channel is a socket, which Node types as either of its directions.
    if (channel && 'write' in channel && 'read' in channel) serve?.(channel as Duplex);
    // A terminal signals the whole group, so the launcher already has these: wait for its cleanup.
    for (const signal of ['SIGINT', 'SIGQUIT', 'SIGHUP'] as const) process.on(signal, () => {});
    // This one is usually sent to a single process.
    process.on('SIGTERM', () => child.kill('SIGTERM'));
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
  await recordRequest(name, { run, needsLease: name === 'start' && args.join('') === '' });
} catch (error) {
  console.error(`android-runner: this run is not recorded: ${String(error)}`);
}
process.exit(await run({}));
