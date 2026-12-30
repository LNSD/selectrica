import { Context, Duration, Effect, Option, Random, type Redacted, Schedule, Schema } from 'effect';
import * as Headers from 'effect/http/Headers';
import * as HttpClient from 'effect/http/HttpClient';
import type * as HttpClientError from 'effect/http/HttpClientError';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import type * as HttpClientResponse from 'effect/http/HttpClientResponse';
import type { Activity, RequestName } from './activity';
import { Credential, type IssuedCredential, RefusedCredential } from './credential';
import { recordRejection } from './evidence';
import {
  ClientFailure,
  classify,
  type RequestContext,
  signedOut,
  signInUnreadable,
  tookTooLong,
} from './failure';
import type { Part } from './paging';
import { parameters } from './parameters';
import { type NoteTries, recordRequest } from './record-request';
import { runOn, Server, type ServerSession } from './server';
import { isUnreadable } from './tolerant';

/** Decision 8: a repeat-safe request is repeated only after these replies; never after a 429. */
export const repeatedStatuses: ReadonlySet<number> = new Set([408, 500, 502, 503, 504]);

const isRepeatable = (error: HttpClientError.HttpClientError) =>
  error.reason._tag === 'TransportError' ||
  (error.reason._tag === 'StatusCodeError' && repeatedStatuses.has(error.reason.response.status));

/** PAR-003 with its jitter: the base delay doubles; each delay is the base times a factor in the jitter range. */
export const repeatSchedule = Schedule.exponential(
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
 * Where a call adds its one entry: the record of the server it is sent to. A caller that tells of the request in
 * another way provides its own, as the live connection does to count a request on an outage (decision 14).
 */
export const CallRecord = Context.Reference<(session: ServerSession) => Pick<Activity, 'add'>>(
  'selectrica/client/CallRecord',
  { defaultValue: () => (session) => session.activity },
);

/** How a call runs: whether a failed attempt may be repeated, and whether the user entered what it sends. */
interface CallOptions {
  readonly repeat: boolean;
  readonly userEntered: boolean;
}

// A list read in part succeeds, so its span says how many entries were left out. Only a reply that is itself the list
// is counted, as every list read so far is.
const recordEntries = (value: unknown) =>
  Array.isArray(value)
    ? Effect.annotateCurrentSpan({
        'client.entries': value.length,
        'client.unreadable-entries': value.filter(isUnreadable).length,
      })
    : Effect.void;

// Every path of the API names its collection first. All that follows is masked, since any part of it may be an ID;
// `client.name` still says which call it was.
const routeOf = (path: string) => path.replace(/^(\/api\/[^/]+\/).+$/, '$1*');

/** Reads a successful reply as JSON and decodes it with `schema`. */
const decoded =
  <A>(schema: Schema.Decoder<A>) =>
  (response: HttpClientResponse.HttpClientResponse) =>
    Effect.flatMap(response.json, Schema.decodeUnknownEffect(schema, { errors: 'all' })).pipe(
      Effect.tap(recordEntries),
    );

/** Reads one part of a list: its body as `decoded` does, and the cursor in the reply's header `nextHeader`. */
const decodedPart =
  <Item>(schema: Schema.Decoder<ReadonlyArray<Item>>, nextHeader: string) =>
  (response: HttpClientResponse.HttpClientResponse) =>
    Effect.map(
      decoded(schema)(response),
      (items): Part<Item, string> => ({
        items,
        next: Option.filter(Headers.get(response.headers, nextHeader), (next) => next !== ''),
      }),
    );

/**
 * Runs a request and yields what `readReply` makes of its successful reply (adr-004 decisions 6 to 8 and 11).
 *
 * The wait limit bounds the whole call, and alone bounds a request that is not repeat-safe: one given up on early may
 * still be carried out, and the user would send it again. Each attempt of a repeat-safe request has the attempt limit,
 * and a failed one is repeated as PAR-003 sets. Every failure leaves as a `ClientFailure`, and the call adds
 * one entry under `name` to its `CallRecord`. The call runs in the scope of `session`, not of the server current by
 * then: when the server changes, it is interrupted and yields no result.
 */
const run = <A, E>(
  session: ServerSession,
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  readReply: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, E>,
  options: CallOptions,
) =>
  Effect.gen(function* () {
    const record = (yield* CallRecord)(session);
    const http = yield* HttpClient.HttpClient;
    const context: RequestContext = { userEntered: options.userEntered };
    const clientWith = (noteTries: NoteTries) => {
      const checked = http.pipe(HttpClient.filterStatusOk);
      return (
        options.repeat
          ? checked.pipe(
              HttpClient.timeout(parameters.attemptLimit),
              noteTries,
              HttpClient.retry({
                schedule: repeatSchedule,
                times: parameters.repeats.times,
                while: isRepeatable,
              }),
            )
          : noteTries(checked)
      ).pipe(HttpClient.withScope);
    };

    const call = recordRequest(record, name, context, (noteTries) =>
      Effect.gen(function* () {
        const response = yield* clientWith(noteTries).execute(
          HttpClientRequest.prependUrl(request, session.url),
        );
        return yield* readReply(response);
      }).pipe(
        Effect.tapError(recordRejection),
        Effect.catch((error) =>
          Effect.flatMap(classify(error, context), (failure) =>
            Effect.fail(new ClientFailure({ failure })),
          ),
        ),
        Effect.timeout(parameters.waitLimit),
        Effect.catchTag('TimeoutError', () =>
          Effect.fail(new ClientFailure({ failure: tookTooLong })),
        ),
        // Each call has its own scope, so withScope's abort finalizers do not pile up on the server's scope.
        Effect.scoped,
      ),
    );

    // A change of server interrupts the whole call, delays and decode included, not only the request in flight that
    // withScope aborts.
    return yield* runOn(session, call);
  }).pipe(
    // One span per call, named by what it asks for; a failed call's span carries its failure kind. The request's
    // body and headers are never recorded.
    Effect.withSpan(`client ${request.method} ${routeOf(request.url)}`, {
      attributes: { 'client.name': name, 'client.repeat': options.repeat },
    }),
  );

/**
 * Runs a request that only reads data and carries no credential, on the server current when it starts, repeating a
 * failed attempt (decision 8).
 */
export const read = <A>(
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
) =>
  Effect.flatMap(Server, (server) =>
    Effect.flatMap(server.current, (session) =>
      run(session, name, request, decoded(schema), { repeat: true, userEntered: false }),
    ),
  );

/**
 * Sends a request that is not repeat-safe, once, within the same wait limit. The caller names the server session, since
 * what the user typed for one server must not reach another. `userEntered` says whether the user typed what it sends, so
 * a refusal offers to change it and try again (decision 11).
 */
export const send = <A>(
  session: ServerSession,
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
  { userEntered }: { readonly userEntered: boolean },
) => run(session, name, request, decoded(schema), { repeat: false, userEntered });

/** `send` for a request whose successful reply carries nothing to read: its body is ignored, whatever it holds. */
export const sendIgnoringBody = (
  session: ServerSession,
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  { userEntered }: { readonly userEntered: boolean },
) => run(session, name, request, () => Effect.void, { repeat: false, userEntered });

/**
 * Sends the credential as `Authorization: Bearer`, kept redacted.
 *
 * @server since Multica v0.1.8
 */
const authorizationHeader = (
  request: HttpClientRequest.HttpClientRequest,
  token: Redacted.Redacted<string>,
) => HttpClientRequest.bearerToken(request, token);

const runUnder = <A, E>(
  { secret, server }: IssuedCredential,
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  readReply: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, E>,
  { repeat }: { readonly repeat: boolean },
) =>
  run(server, name, authorizationHeader(request, secret), readReply, {
    repeat,
    userEntered: false,
  });

/** `read` under the given credential, on the server session it belongs to. It signals nothing. */
export const readUnder = <A>(
  credential: IssuedCredential,
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
) => runUnder(credential, name, request, decoded(schema), { repeat: true });

/** `sendIgnoringBody` under the given credential, on the server session it belongs to. It signals nothing. */
export const sendIgnoringBodyUnder = (
  { secret, server }: IssuedCredential,
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  { userEntered }: { readonly userEntered: boolean },
) =>
  run(server, name, authorizationHeader(request, secret), () => Effect.void, {
    repeat: false,
    userEntered,
  });

/**
 * Runs a request with the current credential as `Authorization: Bearer`. A refused credential, or none at all, is signalled
 * stamped with the credential the request was sent under (adr-004 decision 13). A 503 from the credential check is
 * a server problem and signals nothing (FR-018). A credential the phone cannot read sends nothing and signals
 * nothing: the sign-in is kept (adr-014 decision 1).
 */
const runSignedIn = <A, E>(
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  readReply: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, E>,
  options: { readonly repeat: boolean },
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
    return yield* runUnder(sentUnder.value, name, request, readReply, options).pipe(
      Effect.tapError((error) =>
        error.failure.kind === 'signed-out' ? refused.signal(sentUnder) : Effect.void,
      ),
    );
  });

/** `read` under the current credential, with what `runSignedIn` says of a refused one. */
export const readSignedIn = <A>(
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
) => runSignedIn(name, request, decoded(schema), { repeat: true });

/** `send` under the current credential, with what `runSignedIn` says of a refused one. */
export const sendSignedIn = <A>(
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
) => runSignedIn(name, request, decoded(schema), { repeat: false });

/** `sendIgnoringBody` under the current credential, with what `runSignedIn` says of a refused one. */
export const sendIgnoringBodySignedIn = (
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
) => runSignedIn(name, request, () => Effect.void, { repeat: false });

/** `readSignedIn` for one part of a list whose reply names the next part in the header `nextHeader`. */
export const readPartSignedIn = <Item>(
  name: RequestName,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<ReadonlyArray<Item>>,
  nextHeader: string,
) => runSignedIn(name, request, decodedPart(schema, nextHeader), { repeat: true });
