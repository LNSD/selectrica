import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';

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
 * The reply forms the client can process, sent as `X-Client-Capabilities` (adr-004 decision 4). A feature that
 * processes a newer form adds its token here when it lands, with the Multica release that honours it in a
 * `@server` tag beside it. While the list is empty the header is not sent.
 */
export const replyForms: ReadonlyArray<string> = [];

/** Adds the client's identity, and its reply forms when there are any, to every request of the given client. */
export const transport = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const identity = yield* ClientIdentity;
    const client = yield* HttpClient.HttpClient;
    const headers: Record<string, string> = {
      [platformHeader]: 'mobile',
      [versionHeader]: identity.version,
      [osHeader]: identity.os,
      ...(replyForms.length > 0 ? { [replyFormsHeader]: replyForms.join(',') } : {}),
    };
    // Decision 2: trace propagation is off for every request, so no `b3` or `traceparent` header is sent.
    return client.pipe(
      HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
      HttpClient.transform((response) =>
        Effect.provideService(response, HttpClient.TracerPropagationEnabled, false),
      ),
    );
  }),
);

/**
 * The one transport of the app, over `fetch` (adr-004 decision 1). It sends no cookie from the platform's store and
 * keeps none it is sent: the only cookie the app sends is the session it renews, set by the call itself, so no
 * session is kept outside the phone's protected store or sent with a request that should carry none (adr-004
 * decision 5, adr-014 decisions 1 and 7).
 */
export const layer = transport.pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { credentials: 'omit' })),
);
