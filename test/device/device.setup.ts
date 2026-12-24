import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ProvidedDevice, provideDevice } from '@selectrica/android-runner/device';
import type { TestProject } from 'vitest/node';
import { installDebugBuild, prepareDebugBuild } from './debug-build';
import { startMetro } from './metro';

declare module 'vitest' {
  interface ProvidedContext {
    device: ProvidedDevice;
  }
}

/** Prints what each file recorded, from here because Vitest can hide what a passing test logs. */
const report = (evidence: string) => {
  for (const file of globSync('{,*/}scenarios.json', { cwd: evidence })) {
    const { run, selected, scenarios } = JSON.parse(readFileSync(join(evidence, file), 'utf8'));
    for (const { id, title, outcome, seconds, reason } of scenarios) {
      console.log(
        `${outcome}  ${id ?? title}${reason ? `: ${reason}` : ` (${seconds.toFixed(1)}s)`}`,
      );
    }
    if (run === 'partial')
      console.log(
        `PARTIAL RUN: ${selected} of ${scenarios.length} scenarios selected; this is not a full acceptance run`,
      );
  }
  console.log(`evidence: ${evidence}`);
};

/**
 * Gets the suite its emulator with the debug build of this source installed, and one Metro for the whole run. All of it
 * is given back when the tests are done, or at once when the setup fails.
 */
export default async function setup({ provide, vitest }: TestProject) {
  // Before the emulator is taken, so a long build keeps it from nobody.
  await prepareDebugBuild();
  const { device, release } = await provideDevice();
  let stopMetro: (() => Promise<void>) | undefined;
  /** Returns the emulator even when Metro does not stop. */
  const giveBack = async (passed: boolean) => {
    try {
      await stopMetro?.();
    } catch (error) {
      await release(false);
      throw error;
    }
    await release(passed);
  };

  try {
    stopMetro = await startMetro(device);
    // The install opens the app, and a debug build loads its JavaScript from Metro.
    await installDebugBuild(device.serial);
  } catch (error) {
    // Vitest runs no teardown for a setup that failed.
    try {
      writeFileSync(join(device.evidence, 'setup-failure.txt'), `${(error as Error).stack}\n`);
    } catch (writeError) {
      console.error('Could not save setup failure', writeError);
    }
    console.log(`evidence: ${device.evidence}`);
    await giveBack(false).catch((cleanup) => {
      throw new AggregateError([error, cleanup], 'the device setup failed, and so did its cleanup');
    });
    throw error;
  }

  provide('device', device);
  return async () => {
    const files = vitest.state.getFiles();
    const ran = files.some(
      (file) => file.result?.state === 'pass' || file.result?.state === 'fail',
    );
    try {
      // A failed setup or teardown fails its suite and no test.
      await giveBack(ran && files.every((file) => file.result?.state !== 'fail'));
    } finally {
      report(device.evidence);
    }
    // Vitest passes a run whose name filter matched nothing.
    if (!ran) throw new Error('no scenario ran: the selection matches none');
  };
}
