/** @module-tag integration */
import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('../../src/app/dev/catalogue');
  vi.unstubAllGlobals();
  vi.resetModules();
});

// A screen that imports the catalogue directly puts it in the store build and in its start, even where nothing opens it.
// It loads every screen afresh, which a busy machine with a cold cache can take longer than the default five seconds over.
test('a release build starts without loading the catalogue', { timeout: 60_000 }, async () => {
  //* Given
  vi.stubGlobal('__DEV__', false);
  vi.resetModules();
  const loaded = vi.fn();
  vi.doMock('../../src/app/dev/catalogue', () => {
    loaded();
    return { default: () => null };
  });

  //* When
  await import('../../src/app/navigator');

  //* Then
  expect(loaded).not.toHaveBeenCalled();
});
