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
import { HttpClient, type HttpClientError, HttpClientRequest } from 'effect/http';
import { Credential, RefusedCredential } from './credential';
import {
  ClientFailure,
  classify,
  type Failure,
  type RequestContext,
  signedOut,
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

/**
 * Runs a request that only reads data and decodes its reply (adr-004 decisions 6 to 8 and 11).
 *
 * The wait limit bounds the whole call. Each attempt has the attempt limit, and a failed attempt is repeated as
 * PAR-003 sets. Every failure leaves as a `ClientFailure` and is kept as the last failure. The call runs in the
 * current server's scope: when the server changes, it is interrupted and yields no result. Interrupting the caller
 * interrupts the call.
 */
export const read = <A>(request: HttpClientRequest.HttpClientRequest, schema: Schema.Decoder<A>) =>
  Effect.gen(function* () {
    const session = yield* (yield* Server).current;
    const lastFailure = yield* LastFailure;
    const client = (yield* HttpClient.HttpClient).pipe(
      HttpClient.filterStatusOk,
      HttpClient.timeout(parameters.attemptLimit),
      HttpClient.retry({
        schedule: repeatSchedule,
        times: parameters.repeats.times,
        while: isRepeatable,
      }),
      HttpClient.withScope,
    );
    const decode = Schema.decodeUnknownEffect(schema, { errors: 'all' });
    const context: RequestContext = { userEntered: false };

    const fail = (failure: Failure, status: Option.Option<number>) =>
      Effect.gen(function* () {
        const at = yield* DateTime.now;
        yield* lastFailure.record({ kind: failure.kind, at, server: session.url, status });
        return yield* Effect.fail(new ClientFailure({ failure }));
      });

    const call = Effect.gen(function* () {
      const response = yield* client.execute(HttpClientRequest.prependUrl(request, session.url));
      const body = yield* response.json;
      return yield* decode(body);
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
  });

/**
 * Sends the credential as `Authorization: Bearer`, kept redacted.
 *
 * @server since Multica v0.1.8
 */
const authorizationHeader = (
  request: HttpClientRequest.HttpClientRequest,
  token: Redacted.Redacted<string>,
) => HttpClientRequest.bearerToken(request, token);

/**
 * `read` with the current credential as `Authorization: Bearer`. A refused credential, or none at all, is signalled
 * stamped with the credential the request was sent under (adr-004 decision 13). A 503 from the credential check is
 * a server problem and signals nothing (FR-018).
 */
export const readSignedIn = <A>(
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
) =>
  Effect.gen(function* () {
    const sentUnder = yield* (yield* Credential).current;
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
