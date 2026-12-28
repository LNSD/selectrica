/** @module-tag integration */
import { Effect, Layer } from 'effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import { expect, test, vi } from 'vitest';
import { transport } from '../../src/client/transport';
import { identityLayer } from '../../src/runtime/device';

const build = vi.hoisted(() => ({ version: 'v0.0.1-1-gb22a259-dirty' }));
vi.mock('expo-constants', () => ({ default: { expoConfig: build } }));

test('a request tells the server the whole version of the installed build', async () => {
  //* Given
  const sent: Array<Headers> = [];
  const fetch = (async (_url: unknown, init?: RequestInit) => {
    sent.push(new Headers(init?.headers));
    return new Response('{}');
  }) as typeof globalThis.fetch;
  const client = transport.pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch)),
    Layer.provide(identityLayer),
  );

  //* When
  await Effect.runPromise(
    HttpClient.get('https://multica.test/api/config').pipe(Effect.provide(client)),
  );

  //* Then
  expect(sent.map((headers) => headers.get('X-Client-Version'))).toEqual([build.version]);
});
