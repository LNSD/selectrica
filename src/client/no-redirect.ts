import { Context, Effect, Layer } from 'effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import { type ClientIdentity, transport } from './transport';

/**
 * The app's transport, sending no credential, over a `fetch` that follows no redirect, so the caller decides each
 * hop before anything is sent to it, as the server check of adr-004 decision 1 does. React Native's own `fetch`
 * follows redirects natively, HTTPS to HTTP included, and ignores `redirect: 'manual'`; Expo's honours it.
 */
export class NoRedirectClient extends Context.Service<NoRedirectClient, HttpClient.HttpClient>()(
  'client/NoRedirectClient',
) {}

/** A no-redirect client over the given `HttpClient`, which must not follow redirects itself. */
export const over = <E, R>(http: Layer.Layer<HttpClient.HttpClient, E, R>) =>
  Layer.effect(NoRedirectClient, HttpClient.HttpClient).pipe(Layer.provide(http));

/**
 * A no-redirect client over the given `fetch`, which must honour `redirect: 'manual'`. Its layers are fresh: the app's own
 * transport is built from the same `transport` and `FetchHttpClient.layer`, and a shared, memoised build would be the
 * one without this `fetch` and `redirect: 'manual'`, following redirects natively.
 */
export const overFetch = (
  fetch: typeof globalThis.fetch,
): Layer.Layer<NoRedirectClient, never, ClientIdentity> =>
  over(
    Layer.fresh(transport).pipe(
      Layer.provide(Layer.fresh(FetchHttpClient.layer)),
      Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch)),
      Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { redirect: 'manual' })),
    ),
  );

/** Runs an effect that needs an `HttpClient` on the no-redirect client. */
export const onNoRedirect = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const client = yield* NoRedirectClient;
    return yield* Effect.provideService(effect, HttpClient.HttpClient, client);
  });
