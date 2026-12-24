#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { runAndroidLoop } from '@selectrica/android-runner';
import { Cause, Effect, Exit } from 'effect';

const { values: options } = parseArgs({
  options: {
    once: { type: 'boolean', default: false },
    recheck: { type: 'boolean', default: false },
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

const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => controller.abort());
}

const result = await Effect.runPromiseExit(runAndroidLoop(options), { signal: controller.signal });
if (controller.signal.aborted) process.exitCode = 130;
else if (Exit.isFailure(result)) {
  console.error(Cause.pretty(result.cause));
  process.exitCode = 1;
} else process.exitCode = result.value;
