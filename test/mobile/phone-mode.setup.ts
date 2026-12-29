// The app's own native module that says which mode the phone is in: light before each test, until a test turns it.
import { beforeEach, vi } from 'vitest';

export const phoneMode = { current: 'light' as 'light' | 'dark' };

vi.mock('expo', async (original) => {
  const expo = await original<typeof import('expo')>();
  return {
    ...expo,
    requireNativeModule: (name: string) =>
      name === 'PhoneMode' ? { current: () => phoneMode.current } : expo.requireNativeModule(name),
  };
});

beforeEach(() => {
  phoneMode.current = 'light';
});
