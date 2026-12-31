// The app's own native modules: one says which mode the phone is in, light before each test, until a test turns it. The
// other puts Quote in the menu over selected text, which a test chooses with a `quote` event.
import { createElement } from 'react';
import { beforeEach, vi } from 'vitest';

export const phoneMode = { current: 'light' as 'light' | 'dark' };

vi.mock('expo', async (original) => {
  const expo = await original<typeof import('expo')>();
  return {
    ...expo,
    requireNativeModule: (name: string) =>
      name === 'PhoneMode' ? { current: () => phoneMode.current } : expo.requireNativeModule(name),
    requireNativeView: (name: string) =>
      name === 'QuoteSelection'
        ? (props: object) => createElement(name, props)
        : expo.requireNativeView(name),
  };
});

beforeEach(() => {
  phoneMode.current = 'light';
});
