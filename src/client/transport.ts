import { Context, Effect, Layer, Random } from 'effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientError from 'effect/http/HttpClientError';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { maySendTo } from './api-root';

/** Who the client is, for the `X-Client-*` headers (adr-004 decision 3). */
export class ClientIdentity extends Context.Service<
  ClientIdentity,
  { readonly version: string; readonly os: 'ios' | 'android' }
>()('client/ClientIdentity') {}

/** @server since Multica v0.2.14 */
const platformHeader = 'X-Client-Platform';
/** @server since Multica v0.2.14 */
const versionHeader = 'X-Client-Version';
/** @server since Multica v0.2.14 */
const osHeader = 'X-Client-OS';
/** @server since Multica v0.4.2 */
const replyFormsHeader = 'X-Client-Capabilities';
/**
 * The ID the server takes for a request and writes to its request log as `request_id` (upstream
 * `server/cmd/server/router.go` and `server/internal/middleware/request_logger.go`, read at `v0.1.8`, `v0.1.9` and
 * `8850942`).
 *
 * @server since Multica v0.1.9
 */
const requestIdHeader = 'X-Request-ID';

/** The ID the transport gave a request. Throws for a request it did not prepare: a client wired without it. */
export const requestIdOf = (request: HttpClientRequest.HttpClientRequest) => {
  const id = request.headers[requestIdHeader.toLowerCase()];
  if (id === undefined) throw new Error('a request was sent without the transport of the client');
  return id;
};

/**
 * 128 random bits as hex: an opaque name that says nothing about what it names. Request IDs and the names of stored
 * servers and sign-ins rely on both.
 */
export const randomHex = Effect.map(
  Effect.all(Array.from({ length: 4 }, () => Random.nextIntBetween(0, 0xffffffff))),
  (parts) => parts.map((part) => part.toString(16).padStart(8, '0')).join(''),
);

/** A random UUID, for a route that takes the ID of what it is sent in that form. */
export const randomUuid = Effect.map(randomHex, (hex) =>
  hex.replace(
    /^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/,
    (_, a, b, c, d, e) => `${a}-${b}-4${c}-8${d}-${e}`,
  ),
);

/**
 * The reply forms the client can process, sent as `X-Client-Capabilities` (adr-004 decision 4). A feature that
 * processes a newer form adds its token here when it lands, with the Multica release that honours it in a
 * `@server` tag beside it. While the list is empty the header is not sent.
 */
export const replyForms: ReadonlyArray<string> = [];

/**
 * Adds the client's identity, its reply forms when there are any, and an ID of its own to every request of the given
 * client, and keeps every reply out of the platform's HTTP cache on disk, which sign-out would not reach. A call cannot
 * ask for the cache: what it sets is replaced here. A request to an address the app may not send to fails before it is
 * sent (adr-004 decision 1).
 */
export const transport = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const identity = yield* ClientIdentity;
    const client = yield* HttpClient.HttpClient;
    const headers: Record<string, string> = {
      [platformHeader]: 'mobile',
      [versionHeader]: identity.version,
      [osHeader]: identity.os,
      'Cache-Control': 'no-store',
      ...(replyForms.length > 0 ? { [replyFormsHeader]: replyForms.join(',') } : {}),
    };
    // Decision 2: trace propagation is off for every request, so no `b3` or `traceparent` header is sent.
    return client.pipe(
      HttpClient.mapRequestEffect((request) =>
        maySendTo(request.url)
          ? Effect.succeed(request)
          : Effect.fail(
              new HttpClientError.HttpClientError({
                reason: new HttpClientError.InvalidUrlError({ request }),
              }),
            ),
      ),
      HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
      // Runs again for each repeat, so every try has an ID of its own.
      HttpClient.mapRequestEffect((request) =>
        Effect.map(randomHex, (id) => HttpClientRequest.setHeader(request, requestIdHeader, id)),
      ),
      HttpClient.transform((response) =>
        Effect.provideService(response, HttpClient.TracerPropagationEnabled, false),
      ),
    );
  }),
);

/**
 * The one transport of the app, over the given `fetch` (adr-004 decision 1), which must honour `redirect: 'manual'` and
 * `credentials: 'omit'`. React Native's own `fetch` ignores the first and follows redirects natively, HTTPS to HTTP
 * included; Expo's honours both.
 *
 * It follows no redirect: a request can carry what the user typed for one server or its session, which must not reach
 * another origin. The caller gets the redirect as the reply and refuses it as unreadable; the server check alone
 * decides where it leads.
 *
 * It sends no cookie from the platform's store and keeps none it is sent: the only cookie the app sends is the session
 * it renews, set by the call itself, so no session is kept outside the phone's protected store or sent with a request
 * that should carry none (adr-004 decision 5, adr-014 decisions 1 and 7).
 */
export const overFetch = (fetch: typeof globalThis.fetch) =>
  transport.pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch)),
    Layer.provide(
      Layer.succeed(FetchHttpClient.RequestInit, { redirect: 'manual', credentials: 'omit' }),
    ),
  );
