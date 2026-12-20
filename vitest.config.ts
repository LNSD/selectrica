import { defineConfig } from 'vitest/config';
import { reactNative } from 'vitest-native';
import { jestCompatSetup, jestMockTransform } from 'vitest-native/jest-compat';

// Seeds faker before every test, in both projects.
const fakerSetup = './test/faker.setup.ts';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'logic',
          include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
          setupFiles: [fakerSetup],
        },
      },
      {
        // expo-router/testing-library calls jest.mock and jest.useFakeTimers itself, so the
        // screen tests need the jest-compat layer until Expo supports Vitest (expo/expo#39654).
        plugins: [reactNative({ platform: 'android' }), jestMockTransform()],
        test: {
          name: 'mobile',
          include: ['test/mobile/**/*.test.tsx'],
          environment: 'node',
          // Effect's scheduler yields through queueMicrotask. Faked, as expo-router's jest.useFakeTimers() fakes it,
          // the scheduler and the fake clock feed each other and the run exhausts its memory.
          fakeTimers: { toNotFake: ['queueMicrotask'] },
          setupFiles: [jestCompatSetup, fakerSetup],
        },
      },
    ],
  },
});
