import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';

/** Who the client is, for the `X-Client-*` headers (adr-004 decision 3). */
export class ClientIdentity extends Context.Service<
  ClientIdentity,
  { readonly version: string; readonly os: 'ios' | 'android' }
>()('client/ClientIdentity') {}

/**
 * The reply forms the client can process, sent as `X-Client-Capabilities` (adr-004 decision 4). A feature that
 * processes a newer form adds its token here when it lands. While the list is empty the header is not sent.
 */
export const replyForms: ReadonlyArray<string> = [];

/** Adds the client's identity, and its reply forms when there are any, to every request of the given client. */
export const transport = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const identity = yield* ClientIdentity;
    const client = yield* HttpClient.HttpClient;
    const headers: Record<string, string> = {
      'X-Client-Platform': 'mobile',
      'X-Client-Version': identity.version,
      'X-Client-OS': identity.os,
      ...(replyForms.length > 0 ? { 'X-Client-Capabilities': replyForms.join(',') } : {}),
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

/** The one transport of the app, over `fetch` (adr-004 decision 1). */
export const layer = transport.pipe(Layer.provide(FetchHttpClient.layer));
