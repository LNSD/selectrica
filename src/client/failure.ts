import { Cause, Context, Data, DateTime, Effect, Option, Schema } from 'effect';
import { HttpClientError, type HttpClientResponse } from 'effect/http';

/** Why the user is not allowed. HYP-001: the disabled-account and app-credential 403s are not yet told apart. */
export type NotAllowedReason = 'account-deleted' | 'not-allowed-on-server' | 'role';

/**
 * A failure in the user's terms: one kind of FR-012 with its next step of FR-056 (adr-004 decision 11). It never
 * carries a status code, the server's wording or reply content (FR-013, FR-027).
 */
export type Failure =
  | {
      readonly kind:
        | 'unreachable'
        | 'took-too-long'
        | 'server-problem'
        | 'unreadable'
        | 'sign-in-unreadable';
      readonly nextStep: 'try-again';
    }
  | { readonly kind: 'signed-out'; readonly nextStep: 'sign-in-again' }
  | { readonly kind: 'not-allowed'; readonly reason: NotAllowedReason; readonly nextStep: 'none' }
  | { readonly kind: 'feature-turned-off' | 'not-found'; readonly nextStep: 'none' }
  | { readonly kind: 'not-accepted'; readonly nextStep: 'try-again' | 'none' }
  | {
      readonly kind: 'too-many-requests';
      readonly nextStep: 'wait';
      /** When the user may try again, only where `Retry-After` states it (decision 12). */
      readonly retryAt: Option.Option<DateTime.Utc>;
    };

export class ClientFailure extends Data.TaggedError('ClientFailure')<{
  readonly failure: Failure;
}> {}

const unreachable: Failure = { kind: 'unreachable', nextStep: 'try-again' };
export const tookTooLong: Failure = { kind: 'took-too-long', nextStep: 'try-again' };
export const signedOut: Failure = { kind: 'signed-out', nextStep: 'sign-in-again' };
export const unreadable: Failure = { kind: 'unreadable', nextStep: 'try-again' };
/** The sign-in on the phone could not be read; nothing was sent (adr-014 decision 1). */
export const signInUnreadable: Failure = { kind: 'sign-in-unreadable', nextStep: 'try-again' };

/** What the request was: whether the user entered something they can change and send again. */
export interface RequestContext {
  readonly userEntered: boolean;
}

/**
 * The feature-off list: the `code` values of a 403 that mean a feature is turned off on the server (FR-020), read
 * from this one place (adr-004 decision 11). The app's own list is empty: no route built so far returns one, and the
 * work that adds a route adds its codes here. A test supplies its own list with `Effect.provideService`.
 */
export const FeatureOffCodes = Context.Reference<ReadonlySet<string>>(
  'selectrica/client/FeatureOffCodes',
  {
    defaultValue: () => new Set(),
  },
);

/** @server since Multica v0.14.1 */
export const accountDeletedCode = 'account_deleted';
/** @server since Multica v0.14.0 */
export const accessNotAllowedCode = 'access_not_allowed';

/**
 * Read only on a 429; response header keys are lower case.
 *
 * @server since Multica v0.17.0
 */
const retryAfterHeader = 'retry-after';

/**
 * The error body, `{"error": <sentence>}`; only its `code` is read.
 *
 * @server since Multica v0.1.8
 */
const ErrorBody = Schema.Struct({
  /**
   * @server present by Multica v0.14.0, unconfirmed (evidence record "How the Multica API works", revision 13,
   * section "The entry of each part the client defines today")
   */
  code: Schema.optionalKey(Schema.String),
});

const decodeErrorBody = Schema.decodeUnknownOption(ErrorBody);

// The body is read as JSON whatever its Content-Type; a body that cannot be read leaves the status to decide.
const readCode = (response: HttpClientResponse.HttpClientResponse) =>
  response.json.pipe(
    Effect.map((body) =>
      Option.flatMap(decodeErrorBody(body), (decoded) => Option.fromUndefinedOr(decoded.code)),
    ),
    Effect.orElseSucceed(() => Option.none<string>()),
  );

// Only `Retry-After` in whole seconds states a wait; X-RateLimit-Requests-Reset is not read (decision 12).
const retryAt = (response: HttpClientResponse.HttpClientResponse) =>
  Effect.gen(function* () {
    const header = response.headers[retryAfterHeader];
    if (header === undefined || !/^\d+$/.test(header.trim())) return Option.none<DateTime.Utc>();
    const now = yield* DateTime.now;
    return Option.some(DateTime.add(now, { seconds: Number(header.trim()) }));
  });

/**
 * Step 2 and 4 of decision 11: a reply with a failure status. The server's error sentence decides nothing here:
 * every row that a sentence would pick out has the same kind and next step as its status's fallback row.
 */
const fromFailureStatus = (
  response: HttpClientResponse.HttpClientResponse,
  context: RequestContext,
): Effect.Effect<Failure> =>
  Effect.gen(function* () {
    const status = response.status;
    if (status === 401) {
      const code = yield* readCode(response);
      return Option.contains(code, accountDeletedCode)
        ? { kind: 'not-allowed', reason: 'account-deleted', nextStep: 'none' }
        : { kind: 'signed-out', nextStep: 'sign-in-again' };
    }
    if (status === 403) {
      const code = yield* readCode(response);
      // adr-004 decision 11 at f04ee84: a 403 is a feature turned off only for a listed code; any other 403,
      // coded or not, is not allowed (HYP-001, DEF-002).
      if (Option.contains(code, accessNotAllowedCode))
        return { kind: 'not-allowed', reason: 'not-allowed-on-server', nextStep: 'none' };
      const featureOffCodes = yield* FeatureOffCodes;
      if (Option.exists(code, (value) => featureOffCodes.has(value)))
        return { kind: 'feature-turned-off', nextStep: 'none' };
      return { kind: 'not-allowed', reason: 'role', nextStep: 'none' };
    }
    if (status === 404) return { kind: 'not-found', nextStep: 'none' };
    // HYP-011: a 408 is told as the server taking too long. On a change it is also an unknown outcome
    // (decision 9), which arrives with the first action.
    if (status === 408) return tookTooLong;
    if (status === 429)
      return { kind: 'too-many-requests', nextStep: 'wait', retryAt: yield* retryAt(response) };
    if (status >= 400 && status < 500)
      return { kind: 'not-accepted', nextStep: context.userEntered ? 'try-again' : 'none' };
    if (status >= 500 && status < 600) return { kind: 'server-problem', nextStep: 'try-again' };
    return unreadable;
  });

/**
 * Decision 11, the one shared step: turns any error of a call into the failure the user is told, and the status the
 * server answered, for the last-failure record. The end of the wait limit is told as `tookTooLong` by the caller.
 */
export const classify = (
  error: unknown,
  context: RequestContext,
): Effect.Effect<{ readonly failure: Failure; readonly status: Option.Option<number> }> => {
  if (!HttpClientError.isHttpClientError(error)) {
    // Step 3: a success reply whose body does not decode.
    return Effect.succeed({ failure: unreadable, status: Option.none() });
  }
  const reason = error.reason;
  switch (reason._tag) {
    case 'TransportError':
      // Step 1: a timeout and a transport failure carry the same reason tag; the cause tells them apart.
      return Effect.succeed({
        failure: Cause.isTimeoutError(reason.cause) ? tookTooLong : unreachable,
        status: Option.none(),
      });
    case 'StatusCodeError':
      return Effect.map(fromFailureStatus(reason.response, context), (failure) => ({
        failure,
        status: Option.some(reason.response.status),
      }));
    default:
      return Effect.succeed({ failure: unreadable, status: Option.none() });
  }
};

/**
 * The failure a client call ended with. A failure that is not a `ClientFailure` is a defect of the app: the user is
 * told it as a reply not read, and the developer gets the cause, which the user's message drops.
 */
export const failureOf = (cause: Cause.Cause<ClientFailure>): Failure =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => {
      if (__DEV__) console.error(Cause.pretty(cause));
      return unreadable;
    },
    onSome: (error) => error.failure,
  });
