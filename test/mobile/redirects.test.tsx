/** @module-tag integration */
import { Effect, Layer } from 'effect';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { renewSession } from '../../src/client/account';
import { readReadiness } from '../../src/client/server-check';
import type { ClientServices } from '../../src/client/services';
import { sendCode, verifyCode } from '../../src/client/sign-in';
import {
  credentialHere,
  fixedCredential,
  ignoredRefusals,
  onServerHere,
  testRecording,
} from '../../src/client/test-transport';
import { readWorkspaces } from '../../src/client/workspaces';
import { liveClient } from '../../src/runtime/runtime';

// Expo's fetch honours `redirect: 'manual'` on the phone; React Native's global one follows every redirect.
const expoFetch = vi.hoisted(() => vi.fn<typeof globalThis.fetch>());
vi.mock('expo/fetch', () => ({ fetch: expoFetch }));

type Call = Effect.Effect<unknown, unknown, ClientServices>;

const email = 'person@example.test';

describe('a request the server answers with a redirect to another origin', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    expoFetch.mockReset();
  });

  test.each<readonly [string, string, Call]>([
    ['asking for a code', '/auth/send-code', onServerHere((here) => sendCode(here, email))],
    [
      'checking a code',
      '/auth/verify-code',
      onServerHere((here) => verifyCode(here, email, '123456')),
    ],
    ['renewing a session', '/api/me', Effect.flatMap(credentialHere('session'), renewSession)],
    ['a signed-in read', '/api/workspaces', readWorkspaces],
    ['the server check', '/readyz', readReadiness({ scheme: 'https', host: 'multica.test' })],
  ])('is sent once and not followed: %s', async (_, path, call) => {
    //* Given
    const answer = async () =>
      new Response(null, { status: 307, headers: { location: `https://other.test${path}` } });
    const following = vi.fn(answer);
    vi.stubGlobal('fetch', following);
    expoFetch.mockImplementation(answer);
    const app = Layer.mergeAll(
      Layer.provideMerge(fixedCredential(), liveClient),
      ignoredRefusals,
      testRecording(),
    );

    //* When
    await Effect.runPromiseExit(Effect.provide(call, app));

    //* Then
    expect(following).not.toHaveBeenCalled();
    expect(expoFetch).toHaveBeenCalledOnce();
    const [url, init] = expoFetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe(path);
    expect(init).toMatchObject({ redirect: 'manual', credentials: 'omit' });
  });
});
