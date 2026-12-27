import { Effect, Layer, Option, Redacted, Ref } from 'effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientError from 'effect/http/HttpClientError';
import type * as HttpClientRequest from 'effect/http/HttpClientRequest';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import type { Socket } from 'effect/socket';
import { Credential, type CredentialUnavailable, RefusedCredential } from './credential';
import * as Image from './image';
import * as NoRedirect from './no-redirect';
import * as Server from './server';
import { noSignals } from './test-signals';
import { fakeSockets } from './test-socket';
import { ClientIdentity, transport } from './transport';

/** Answers a request with a web `Response`, or fails it as the transport would. */
export type Answer = (
  request: HttpClientRequest.HttpClientRequest,
) => Response | Effect.Effect<Response, HttpClientError.HttpClientError>;

/**
 * A test `HttpClient` built from a plain function, with no network (adr-004 decision 27). Every later issue reuses
 * it: the real client runs over it, so only the transport is replaced.
 */
export const answering = (answer: Answer) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => {
      const answered = answer(request);
      return Effect.map(
        Effect.isEffect(answered) ? answered : Effect.succeed(answered),
        (response) => HttpClientResponse.fromWeb(request, response),
      );
    }),
  );

/** A failure to reach the server, as `fetch` reports it. */
export const transportFailure = (request: HttpClientRequest.HttpClientRequest) =>
  Effect.fail(
    new HttpClientError.HttpClientError({
      reason: new HttpClientError.TransportError({
        request,
        cause: new TypeError('Network request failed'),
      }),
    }),
  );

export const testServerUrl = 'https://multica.test';

// What the app's tests record with. The client imports no other module of src/, so the test setup supplies it.
let recording: Layer.Layer<never> = Layer.empty;

/** Makes every client layer built here record its spans and logs with `layer`, and returns what they used before. */
export const recordWith = (layer: Layer.Layer<never>) => {
  const previous = recording;
  recording = layer;
  return previous;
};

/** What the test setup records with, for a test that builds its own layers instead of the client's. */
export const testRecording = () => recording;

/** The token a test credential carries unless a test supplies its own. */
export const testToken = 'mul_test';

/** Runs a call that names its server on the one the client is on. */
export const onServerHere = <A, E, R>(
  call: (server: Server.ServerSession) => Effect.Effect<A, E, R>,
) => Effect.flatMap(Server.Server, (server) => Effect.flatMap(server.current, call));

/** The given token as a credential of the server the client is on. */
export const credentialHere = (token: string) =>
  Effect.gen(function* () {
    const server = yield* (yield* Server.Server).current;
    return { secret: Redacted.make(token), server };
  });

/** The credential whose secret `read` yields, belonging to the server current when the read starts. */
export const credentialFrom = (
  read: Effect.Effect<Option.Option<Redacted.Redacted<string>>, CredentialUnavailable>,
) =>
  Layer.effect(
    Credential,
    Effect.map(Server.Server, ({ current }) => ({
      current: Effect.flatMap(current, (server) =>
        Effect.map(
          read,
          Option.map((secret) => ({ secret, server })),
        ),
      ),
    })),
  );

/** A credential that is always `token`. */
export const fixedCredential = (token: string = testToken) =>
  credentialFrom(Effect.succeed(Option.some(Redacted.make(token))));

/** A refused-credential signal that does nothing. */
export const ignoredRefusals = Layer.succeed(RefusedCredential, { signal: () => Effect.void });

/** A refused-credential signal that keeps every signal's stamp, for a test to read. */
export const recordedRefusals = (stamps: Ref.Ref<ReadonlyArray<Option.Option<string>>>) =>
  Layer.succeed(RefusedCredential, {
    signal: (sentUnder) =>
      Ref.update(stamps, (all) => [
        ...all,
        Option.map(sentUnder, ({ secret }) => Redacted.value(secret)),
      ]),
  });

export interface ClientLayerOptions {
  readonly url?: string;
  readonly credential?: Layer.Layer<Credential, never, Server.Server>;
  readonly refused?: Layer.Layer<RefusedCredential>;
  readonly os?: 'ios' | 'android';
}

/**
 * The client's services over the given `HttpClient`: the real transport and server, with a fixed credential and a refused-credential signal that does nothing, unless the caller supplies its own. Only the `HttpClient` differs between a test and a recording against a real server.
 */
export const clientServices = (
  http: Layer.Layer<HttpClient.HttpClient>,
  {
    url = testServerUrl,
    credential = fixedCredential(),
    refused = ignoredRefusals,
    os = 'android',
  }: ClientLayerOptions = {},
) => {
  const wired = transport.pipe(
    Layer.provide(http),
    Layer.provide(Layer.succeed(ClientIdentity, { version: '1.2.3', os })),
  );
  return Layer.mergeAll(
    wired,
    // The no-redirect client runs over the same answers; a test answer follows no redirect by itself.
    NoRedirect.over(wired),
    Layer.provideMerge(credential, Server.layer(url)),
    refused,
    recording,
  );
};

/**
 * What the app's runtime is built over, as `appServices` takes it, over the given answer: the real transport, server
 * and no-redirect client, device signals that never fire, and sockets that never open unless the test supplies its
 * own. The credential comes from the app's own session, as in the app.
 */
export const appClientLayer = (
  answer: Answer,
  {
    url = testServerUrl,
    os = 'android',
    sockets = fakeSockets().layer,
  }: ClientLayerOptions & { readonly sockets?: Layer.Layer<Socket.WebSocketConstructor> } = {},
) => {
  const identity = Layer.succeed(ClientIdentity, { version: '1.2.3', os });
  const wired = transport.pipe(Layer.provide(answering(answer)), Layer.provide(identity));
  return Layer.mergeAll(
    wired,
    NoRedirect.over(wired),
    // Over the bare answers, so a header the image client let through would reach them.
    Image.over(answering(answer)),
    Server.layer(url),
    noSignals,
    identity,
    sockets,
    recording,
  );
};

/** The client's services over the given answer, with no network. */
export const clientLayer = (answer: Answer, options: ClientLayerOptions = {}) =>
  clientServices(answering(answer), options);

/** A JSON reply with the given status and headers. */
export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
