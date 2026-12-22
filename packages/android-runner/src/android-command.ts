#!/usr/bin/env node
// Runs one Android command and records it with the shared daemon. This file imports nothing outside
// Node but types: when the client cannot even load, the command still runs on the launcher.
import { spawn } from 'node:child_process';
import { constants } from 'node:os';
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
const launch = (env: Record<string, string>) => {
  launched ??= new Promise((resolve) => {
    const child = spawn(program, [...fixed, ...args], {
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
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
  await recordRequest(name, launch);
} catch (error) {
  console.error(`android-runner: this run is not recorded: ${String(error)}`);
}
process.exit(await launch({}));
