import {
  DateTime,
  Duration,
  Effect,
  Fiber,
  Option,
  Random,
  type Redacted,
  Schedule,
  Schema,
} from 'effect';
import {
  HttpClient,
  type HttpClientError,
  HttpClientRequest,
  type HttpClientResponse,
} from 'effect/http';
import { Credential, RefusedCredential } from './credential';
import {
  ClientFailure,
  classify,
  type Failure,
  type RequestContext,
  signedOut,
  signInUnreadable,
  tookTooLong,
} from './failure';
import { LastFailure } from './last-failure';
import { parameters } from './parameters';
import { Server } from './server';

// Decision 8: a repeat-safe request is repeated only after these replies; never after a 429.
const repeatedStatuses: ReadonlySet<number> = new Set([408, 500, 502, 503, 504]);

const isRepeatable = (error: HttpClientError.HttpClientError) =>
  error.reason._tag === 'TransportError' ||
  (error.reason._tag === 'StatusCodeError' && repeatedStatuses.has(error.reason.response.status));

// PAR-003 with its jitter: the base delay doubles; each delay is the base times a factor in the jitter range.
const repeatSchedule = Schedule.exponential(
  parameters.repeats.firstDelay,
  parameters.repeats.factor,
).pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.map(Random.nextBetween(parameters.jitter.min, parameters.jitter.max), (factor) =>
      Duration.times(duration, factor),
    ),
  ),
);

/** How a call runs: whether a failed attempt may be repeated, and whether the user entered what it sends. */
interface CallOptions {
  readonly repeat: boolean;
  readonly userEntered: boolean;
}

/** Reads a successful reply as JSON and decodes it with `schema`. */
const decoded =
  <A>(schema: Schema.Decoder<A>) =>
  (response: HttpClientResponse.HttpClientResponse) =>
    Effect.flatMap(response.json, Schema.decodeUnknownEffect(schema, { errors: 'all' }));

/**
 * Runs a request and yields what `readReply` makes of its successful reply (adr-004 decisions 6 to 8 and 11).
 *
 * The wait limit bounds the whole call. Each attempt has the attempt limit, and a failed attempt of a repeat-safe
 * request is repeated as PAR-003 sets. Every failure leaves as a `ClientFailure` and is kept as the last failure.
 * The call runs in the current server's scope: when the server changes, it is interrupted and yields no result.
 * Interrupting the caller interrupts the call.
 */
const run = <A, E>(
  request: HttpClientRequest.HttpClientRequest,
  readReply: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, E>,
  options: CallOptions,
) =>
  Effect.gen(function* () {
    const session = yield* (yield* Server).current;
    const lastFailure = yield* LastFailure;
    const base = (yield* HttpClient.HttpClient).pipe(
      HttpClient.filterStatusOk,
      HttpClient.timeout(parameters.attemptLimit),
    );
    const client = (
      options.repeat
        ? base.pipe(
            HttpClient.retry({
              schedule: repeatSchedule,
              times: parameters.repeats.times,
              while: isRepeatable,
            }),
          )
        : base
    ).pipe(HttpClient.withScope);
    const context: RequestContext = { userEntered: options.userEntered };

    const fail = (failure: Failure, status: Option.Option<number>) =>
      Effect.gen(function* () {
        const at = yield* DateTime.now;
        yield* lastFailure.record({ kind: failure.kind, at, server: session.url, status });
        return yield* Effect.fail(new ClientFailure({ failure }));
      });

    const call = Effect.gen(function* () {
      const response = yield* client.execute(HttpClientRequest.prependUrl(request, session.url));
      return yield* readReply(response);
    }).pipe(
      Effect.catch((error) =>
        Effect.flatMap(classify(error, context), ({ failure, status }) => fail(failure, status)),
      ),
      Effect.timeout(parameters.waitLimit),
      Effect.catchTag('TimeoutError', () => fail(tookTooLong, Option.none())),
      // Each call has its own scope, so withScope's abort finalizers do not pile up on the server's scope.
      Effect.scoped,
    );

    // Forked into the server's scope so a change of server interrupts the whole call, delays and decode included,
    // not only the request in flight that withScope aborts.
    const fiber = yield* Effect.forkIn(call, session.scope);
    // Interrupting the caller, as leaving a screen does, stops the call and its repeats too (FR-008); joining
    // alone would leave it running in the server's scope.
    return yield* Fiber.join(fiber).pipe(Effect.onInterrupt(() => Fiber.interrupt(fiber)));
  }).pipe(
    // One span per call, named by what it asks for; a failed call's span carries its failure kind. The request's
    // body and headers are never recorded.
    Effect.withSpan(`client ${request.method} ${request.url}`, {
      attributes: { 'client.repeat': options.repeat },
    }),
  );

/** Runs a request that only reads data, repeating a failed attempt (decision 8). */
export const read = <A>(request: HttpClientRequest.HttpClientRequest, schema: Schema.Decoder<A>) =>
  run(request, decoded(schema), { repeat: true, userEntered: false });

/**
 * Sends a request that is not repeat-safe, once, within the same wait limit. `userEntered` says whether the user
 * typed what it sends, so a refusal offers to change it and try again (decision 11).
 */
export const send = <A>(
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
  { userEntered }: { readonly userEntered: boolean },
) => run(request, decoded(schema), { repeat: false, userEntered });

/** `send` for a request whose successful reply carries nothing to read: its body is ignored, whatever it holds. */
export const sendIgnoringBody = (
  request: HttpClientRequest.HttpClientRequest,
  { userEntered }: { readonly userEntered: boolean },
) => run(request, () => Effect.void, { repeat: false, userEntered });

/**
 * Sends the credential as `Authorization: Bearer`, kept redacted.
 *
 * @server since Multica v0.1.8
 */
export const authorizationHeader = (
  request: HttpClientRequest.HttpClientRequest,
  token: Redacted.Redacted<string>,
) => HttpClientRequest.bearerToken(request, token);

/**
 * `read` with the current credential as `Authorization: Bearer`. A refused credential, or none at all, is signalled
 * stamped with the credential the request was sent under (adr-004 decision 13). A 503 from the credential check is
 * a server problem and signals nothing (FR-018). A credential the phone cannot read sends nothing and signals
 * nothing: the sign-in is kept (adr-014 decision 1).
 */
export const readSignedIn = <A>(
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
) =>
  Effect.gen(function* () {
    const sentUnder = yield* (yield* Credential).current.pipe(
      Effect.catchTag('CredentialUnavailable', () =>
        Effect.fail(new ClientFailure({ failure: signInUnreadable })),
      ),
    );
    const refused = yield* RefusedCredential;
    if (Option.isNone(sentUnder)) {
      yield* refused.signal(sentUnder);
      return yield* Effect.fail(new ClientFailure({ failure: signedOut }));
    }
    return yield* read(authorizationHeader(request, sentUnder.value), schema).pipe(
      Effect.tapError((error) =>
        error.failure.kind === 'signed-out' ? refused.signal(sentUnder) : Effect.void,
      ),
    );
  });
