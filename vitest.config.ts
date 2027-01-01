import { defineConfig, type TestProjectConfiguration } from 'vitest/config';
import { reactNative } from 'vitest-native';

// Seeds faker before every test, in both projects.
const fakerSetup = './test/faker.setup.ts';
// Prints the app's spans and logs for a failing test, and nothing for a passing one, in both projects.
const traceSetup = './test/trace.setup.ts';

// The suites that need no server and pass on any change: the ones mutation testing runs (stryker.config.mjs).
export const offlineProjects: Array<TestProjectConfiguration> = [
  {
    test: {
      name: 'logic',
      include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
      exclude: ['test/bounds/**', 'test/device/**', 'test/exchanges/claim.test.ts'],
      setupFiles: [fakerSetup, traceSetup],
    },
  },
  {
    // The screen tests render the app's real React Navigation stack, so vitest-native's stand-in for it stays off.
    plugins: [reactNative({ platform: 'android', presets: { navigation: false } })],
    test: {
      name: 'mobile',
      include: ['test/mobile/**/*.test.tsx'],
      environment: 'node',
      // Effect's scheduler yields through queueMicrotask. Faked, as vi.useFakeTimers() in render-app.tsx fakes it,
      // the scheduler and the fake clock feed each other and the run exhausts its memory.
      fakeTimers: { toNotFake: ['queueMicrotask'] },
      setupFiles: [
        fakerSetup,
        traceSetup,
        './test/mobile/engine.setup.ts',
        './test/mobile/secure-store.setup.ts',
        './test/mobile/file-system.setup.ts',
        './test/mobile/clipboard.setup.ts',
        './test/mobile/image-picker.setup.ts',
        './test/mobile/phone-mode.setup.ts',
      ],
    },
  },
];

// The claim, which fails while an owed outcome is missing, and the suites that start servers.
const otherProjects: Array<TestProjectConfiguration> = [
  {
    // The compatibility claim at both bounds; it fails while an owed outcome has no exchange (adr-006 decision 13).
    test: {
      name: 'claim',
      include: ['test/exchanges/claim.test.ts'],
    },
  },
  {
    // Starts a Multica server at each bound of the supported range in containers; needs Docker or Podman.
    test: {
      name: 'bounds',
      include: ['test/bounds/bounds.test.ts'],
    },
  },
  {
    // Records the exchanges at both bounds into test/exchanges/fixtures; started by hand.
    test: {
      name: 'record',
      include: ['test/bounds/record.test.ts'],
    },
  },
  {
    // The app against a self-hosted server on an emulator that the global setup gets; started by hand.
    test: {
      name: 'device',
      include: ['test/device/**/*.test.ts'],
      globalSetup: './test/device/device.setup.ts',
    },
  },
];

export const testTags = [
  { name: 'unit', description: 'Isolated functions, schemas and services' },
  { name: 'integration', description: 'Modules working together, screens and server startup' },
  { name: 'contract', description: 'Recorded API exchanges and release compatibility' },
  { name: 'e2e', description: 'Installed app on Android' },
  { name: 'smoke', description: 'Server health, cold launch and sign-in' },
  { name: 'property', description: 'Properties over generated inputs' },
  { name: 'functional', description: 'Device journeys for the first device tier' },
  { name: 'catalogue', description: 'Full visual acceptance in both appearances' },
];

export default defineConfig({
  test: {
    projects: [...offlineProjects, ...otherProjects],
    tags: testTags,
  },
});
