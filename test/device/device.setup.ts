import { type ProvidedDevice, provideDevice } from '@selectrica/android-runner/device';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    device: ProvidedDevice;
  }
}

/** Gets the suite its emulator, and returns it when the tests are done. */
export default async function setup({ provide, vitest }: TestProject) {
  const { device, release } = await provideDevice();
  provide('device', device);
  return () => release(vitest.state.getCountOfFailedTests() === 0);
}
