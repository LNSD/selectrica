/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';
import { testRecording } from './test-transport';
import * as Transport from './transport';

/** Sends the request through the app's transport, and gives the cache header that reached `fetch` on each try. */
const cacheHeadersSent = (request: HttpClientRequest.HttpClientRequest) =>
  Effect.gen(function* () {
    const sent: Array<string | null> = [];
    const fetch: typeof globalThis.fetch = async (_, init) => {
      sent.push(new Headers(init?.headers).get('cache-control'));
      return new Response('{}');
    };
    const app = Transport.overFetch(fetch).pipe(
      Layer.provide(Layer.succeed(Transport.ClientIdentity, { version: '1', os: 'android' })),
    );
    yield* HttpClient.execute(request).pipe(Effect.provide(Layer.merge(app, testRecording())));
    return sent;
  });

describe('the app transport', () => {
  it.effect('has the platform send and keep no cookie', () =>
    Effect.gen(function* () {
      //* Given
      const calls: Array<RequestInit | undefined> = [];
      const fetch: typeof globalThis.fetch = async (_, init) => {
        calls.push(init);
        return new Response('{}');
      };
      const app = Transport.overFetch(fetch).pipe(
        Layer.provide(Layer.succeed(Transport.ClientIdentity, { version: '1', os: 'android' })),
      );

      //* When
      yield* HttpClient.get('https://multica.test/api/config').pipe(
        Effect.provide(Layer.merge(app, testRecording())),
      );

      //* Then
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ credentials: 'omit' });
    }),
  );

  it.effect('keeps a reply out of the platform cache when the request asks for nothing', () =>
    Effect.gen(function* () {
      //* Given
      const request = HttpClientRequest.get('https://multica.test/api/workspaces');

      //* When
      const sent = yield* cacheHeadersSent(request);

      //* Then
      expect(sent).toEqual(['no-store']);
    }),
  );

  it.effect('keeps a reply out of the platform cache when the request asks to be cached', () =>
    Effect.gen(function* () {
      //* Given
      const request = HttpClientRequest.get('https://multica.test/api/workspaces', {
        headers: { 'Cache-Control': 'max-age=3600' },
      });

      //* When
      const sent = yield* cacheHeadersSent(request);

      //* Then
      expect(sent).toEqual(['no-store']);
    }),
  );
});
