/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';
import { onNoRedirect, overFetch } from './no-redirect';
import { testRecording } from './test-transport';
import * as Transport from './transport';

describe('the no-redirect client', () => {
  it.effect(
    'sends through its own fetch with redirect manual, built beside the app transport',
    () =>
      Effect.gen(function* () {
        const sent: Array<RequestRedirect | undefined> = [];
        const manualFetch = (async (_: unknown, init?: RequestInit) => {
          sent.push(init?.redirect);
          return new Response('{}');
        }) as typeof fetch;
        // As in the app: one layer holds the app's transport over the global fetch and the setup client.
        const app = Layer.merge(Transport.layer, overFetch(manualFetch)).pipe(
          Layer.provide(Layer.succeed(Transport.ClientIdentity, { version: '1', os: 'android' })),
        );
        const send = Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          yield* client.execute(HttpClientRequest.get('https://multica.test/api/config'));
        }).pipe(Effect.scoped);

        yield* onNoRedirect(send).pipe(Effect.provide(Layer.merge(app, testRecording())));

        expect(sent).toEqual(['manual']);
      }),
  );
});
