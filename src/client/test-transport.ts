import { Effect, Layer } from 'effect';
import {
  HttpClient,
  HttpClientError,
  type HttpClientRequest,
  HttpClientResponse,
} from 'effect/http';
import * as LastFailure from './last-failure';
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

/** The client's services over the given answer: the real transport, server and last-failure record. */
export const clientLayer = (answer: Answer, url: string = testServerUrl) =>
  Layer.mergeAll(
    transport.pipe(
      Layer.provide(answering(answer)),
      Layer.provide(Layer.succeed(ClientIdentity, { version: '1.2.3', os: 'android' })),
    ),
    Server.layer(url),
    LastFailure.layer,
  );

/** A JSON reply with the given status and headers. */
export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
