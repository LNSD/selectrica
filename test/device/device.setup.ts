import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ProvidedDevice, provideDevice } from '@selectrica/android-runner/device';
import type { TestProject } from 'vitest/node';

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

/** Gets the suite its emulator, and returns it when the tests are done. */
export default async function setup({ provide, vitest }: TestProject) {
  const { device, release } = await provideDevice();
  provide('device', device);
  return async () => {
    const files = vitest.state.getFiles();
    const ran = files.some(
      (file) => file.result?.state === 'pass' || file.result?.state === 'fail',
    );
    // A failed setup or teardown fails its suite and no test.
    await release(ran && files.every((file) => file.result?.state !== 'fail'));
    report(device.evidence);
    // Vitest passes a run whose name filter matched nothing.
    if (!ran) throw new Error('no scenario ran: the selection matches none');
  };
}
