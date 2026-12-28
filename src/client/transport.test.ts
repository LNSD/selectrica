/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { HttpClient } from 'effect/http';
import { testRecording } from './test-transport';
import * as Transport from './transport';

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
});
