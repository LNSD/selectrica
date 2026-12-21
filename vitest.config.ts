import { defineConfig, type TestProjectConfiguration } from 'vitest/config';
import { reactNative } from 'vitest-native';
import { jestCompatSetup, jestMockTransform } from 'vitest-native/jest-compat';

// Seeds faker before every test, in both projects.
const fakerSetup = './test/faker.setup.ts';

// The suites that need no server and pass on any change: the ones mutation testing runs (stryker.config.mjs).
export const offlineProjects: Array<TestProjectConfiguration> = [
  {
    test: {
      name: 'logic',
      include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
      exclude: ['test/bounds/**', 'test/device/**', 'test/exchanges/claim.test.ts'],
      setupFiles: [fakerSetup],
    },
  },
  {
    // The jest-compat layer served the router's test library, which nothing imports now; it is removed on its own.
    // The screen tests render the app's real React Navigation stack, so vitest-native's stand-in for it stays off.
    plugins: [
      reactNative({ platform: 'android', presets: { navigation: false } }),
      jestMockTransform(),
    ],
    test: {
      name: 'mobile',
      include: ['test/mobile/**/*.test.tsx'],
      environment: 'node',
      // Effect's scheduler yields through queueMicrotask. Faked, as vi.useFakeTimers() in render-app.tsx fakes it,
      // the scheduler and the fake clock feed each other and the run exhausts its memory.
      fakeTimers: { toNotFake: ['queueMicrotask'] },
      setupFiles: [jestCompatSetup, fakerSetup],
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
    // The app against a self-hosted server on this worktree's emulator, with TalkBack on; started by hand.
    test: {
      name: 'device',
      include: ['test/device/**/*.test.ts'],
    },
  },
];

export default defineConfig({ test: { projects: [...offlineProjects, ...otherProjects] } });
