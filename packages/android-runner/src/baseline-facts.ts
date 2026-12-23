// What a saved boot depends on, read in the worktree that will boot it. The daemon compares these with what a baseline
// was built from, and never opens any of them.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Effect } from 'effect';
import { runCommand } from './android-process.ts';
import { readText } from './host-processes.ts';
import type { BaselineFacts, Renderer } from './runner-protocol.ts';

/** What the launcher knows and nobody else does. */
export interface Boot {
  readonly renderer: Renderer;
  readonly cores: number;
  /** The SDK package of the system image. */
  readonly image: string;
  readonly flags: string;
}

const GL_DRIVER = '/run/opengl-driver';

const resolved = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

const revisionIn = (directory: string) =>
  /^Pkg\.Revision.*$/m.exec(readText(join(directory, 'source.properties')))?.[0] ?? '';

function adbKey() {
  try {
    const key = readFileSync(join(homedir(), '.android/adbkey.pub'));
    return createHash('sha256').update(key).digest('hex');
  } catch {
    return '';
  }
}

export const readFacts = ({ renderer, cores, image, flags }: Boot) =>
  Effect.gen(function* () {
    const {
      ANDROID_HOME = '',
      ANDROID_GPU_DRIVERS = '',
      __GLX_VENDOR_LIBRARY_NAME = '',
    } = process.env;
    const facts: BaselineFacts = {
      // The SDK's store path changes with every change to the emulator or the image.
      sdk: resolved(ANDROID_HOME),
      emulator: revisionIn(join(ANDROID_HOME, 'emulator')),
      image: `${image} ${revisionIn(join(ANDROID_HOME, image.replaceAll(';', '/')))}`,
      cores,
      flags,
      renderer,
      // The guest trusts the ADB key it booted with; a snapshot would refuse a newer one.
      adbKey: adbKey(),
    };
    if (renderer === 'software') return facts;
    const detected = yield* runCommand('just', ['_android-gpu', 'detect'], {
      timeoutMs: 15_000,
      quiet: true,
    });
    return {
      ...facts,
      gpu: {
        adapter: detected.stdout.trim(),
        // Mesa's from the Android shell, NixOS's own, or one the caller chose.
        driver: `${ANDROID_GPU_DRIVERS} ${resolved(GL_DRIVER)} ${__GLX_VENDOR_LIBRARY_NAME}`,
      },
    };
  });
