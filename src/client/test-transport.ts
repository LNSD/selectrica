import { Effect, Layer, Option, Redacted } from 'effect';
import {
  HttpClient,
  HttpClientError,
  type HttpClientRequest,
  HttpClientResponse,
} from 'effect/http';
import { Credential, noPrompt, refusedCredentialLayer, type SignInPrompt } from './credential';
import * as LastFailure from './last-failure';
import * as NoRedirect from './no-redirect';
import * as Server from './server';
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

/** The token a test credential carries unless a test supplies its own. */
export const testToken = 'mul_test';

/** A credential that is always `token`. */
export const fixedCredential = (token: string = testToken) =>
  Layer.succeed(Credential, { current: Effect.succeed(Option.some(Redacted.make(token))) });

export interface ClientLayerOptions {
  readonly url?: string;
  readonly credential?: Layer.Layer<Credential>;
  readonly prompt?: Layer.Layer<SignInPrompt>;
  readonly os?: 'ios' | 'android';
}

/**
 * The client's services over the given `HttpClient`: the real transport, server, last-failure record and
 * refused-credential signal, with a fixed credential and a prompt that closes at once unless the caller supplies its
 * own. Only the `HttpClient` differs between a test and a recording against a real server.
 */
export const clientServices = (
  http: Layer.Layer<HttpClient.HttpClient>,
  {
    url = testServerUrl,
    credential = fixedCredential(),
    prompt = noPrompt,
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
    Server.layer(url),
    LastFailure.layer,
    refusedCredentialLayer.pipe(Layer.provideMerge(credential), Layer.provide(prompt)),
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
