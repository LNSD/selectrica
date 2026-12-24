/** @module-tag unit */
import { afterEach, describe, expect, it, vi } from 'vitest';

// The server the app starts on, by build: a release build must reach Cloud whatever the build variables say.
const startUrl = async ({ dev, url }: { dev: boolean; url?: string }) => {
  vi.stubGlobal('__DEV__', dev);
  vi.stubEnv('EXPO_PUBLIC_MULTICA_DEV_SERVER_URL', url);
  vi.resetModules();
  return (await import('./dev-server')).devServerUrl;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the server the app starts on', () => {
  it('is Multica Cloud in a release build, even with the development server set', async () => {
    expect(await startUrl({ dev: false, url: 'http://localhost:8080' })).toBe(
      'https://api.multica.ai',
    );
  });

  it('is Multica Cloud in a development build without the development server', async () => {
    expect(await startUrl({ dev: true })).toBe('https://api.multica.ai');
  });

  it('is the development server in a development build that names one', async () => {
    expect(await startUrl({ dev: true, url: 'http://localhost:8080' })).toBe(
      'http://localhost:8080',
    );
  });
});
