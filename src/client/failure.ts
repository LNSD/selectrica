import { Cause, Context, Data, DateTime, Effect, Option, Schema } from 'effect';
import * as HttpClientError from 'effect/http/HttpClientError';
import type * as HttpClientResponse from 'effect/http/HttpClientResponse';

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
  | {
      readonly kind: 'feature-turned-off' | 'not-found' | 'address-not-allowed';
      readonly nextStep: 'none';
    }
  | { readonly kind: 'not-accepted'; readonly nextStep: 'try-again' | 'none' }
  | {
      readonly kind: 'too-many-requests';
      readonly nextStep: 'wait';
      /** When the user may try again, only where `Retry-After` states it (decision 12). */
      readonly retryAt: Option.Option<DateTime.Utc>;
    };

export class ClientFailure extends Data.TaggedError('ClientFailure')<{
  readonly failure: Failure;
  /**
   * Set when a change was refused and may have been made all the same, which its kind alone does not say: the refusal
   * answered a repeat of a try that got no answer, or the server still works on the same key (adr-004 decision 9).
   */
  readonly unsettled?: true;
}> {}

const unreachable: Failure = { kind: 'unreachable', nextStep: 'try-again' };
export const tookTooLong: Failure = { kind: 'took-too-long', nextStep: 'try-again' };
export const signedOut: Failure = { kind: 'signed-out', nextStep: 'sign-in-again' };
export const unreadable: Failure = { kind: 'unreadable', nextStep: 'try-again' };
/** The sign-in on the phone could not be read; nothing was sent (adr-014 decision 1). */
export const signInUnreadable: Failure = { kind: 'sign-in-unreadable', nextStep: 'try-again' };

/** The app may not send to the server's saved address; nothing was sent (adr-004 decision 1). */
const addressNotAllowed: Failure = { kind: 'address-not-allowed', nextStep: 'none' };

/**
 * Whether a change that ended so may have been made all the same (decision 9): no reply came, or none that says. A 408
 * counts, as the server took too long, and a redirect or a reply that does not decode is unreadable.
 */
export const mayHaveHappened = ({ kind }: Failure): boolean => {
  switch (kind) {
    case 'unreachable':
    case 'took-too-long':
    case 'server-problem':
    case 'unreadable':
      return true;
    case 'sign-in-unreadable':
    case 'signed-out':
    case 'not-allowed':
    case 'feature-turned-off':
    case 'not-found':
    case 'address-not-allowed':
    case 'not-accepted':
    case 'too-many-requests':
      return false;
  }
};

/** `mayHaveHappened` of how a call ended, with what only the call knows of its tries. */
export const isUnsettled = ({ failure, unsettled }: ClientFailure): boolean =>
  unsettled === true || mayHaveHappened(failure);

/** What the request was: whether the user entered something they can change and send again. */
export interface RequestContext {
  readonly userEntered: boolean;
  /** Tells a refusal by its status alone, so a refusal whose body never ends keeps nobody waiting. */
  readonly statusOnly?: boolean;
}

/**
 * The server cannot check authenticator codes: it has no key for their secrets, or not the one that sealed them (upstream
 * `server/internal/handler/two_factor.go`, read at `54933bff`).
 *
 * @server since Multica v0.17.3
 */
export const authenticatorOffCode = 'two_factor_not_available';

/**
 * The feature-off list: the `code` values of a 403 that mean a feature is turned off on the server (FR-020), read
 * from this one place (adr-004 decision 11). The work that adds a route adds its codes here. A test supplies its own list with `Effect.provideService`.
 */
export const FeatureOffCodes = Context.Reference<ReadonlySet<string>>(
  'selectrica/client/FeatureOffCodes',
  {
    defaultValue: () => new Set([authenticatorOffCode]),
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

const decodeErrorBody = Schema.decodeUnknownEffect(ErrorBody, { errors: 'all' });

/**
 * The `code` of a refusal. The body is read as JSON whatever its Content-Type; a body that cannot be read or decoded leaves
 * the status to decide, and what was wrong with it goes no further.
 */
export const readCode = (response: HttpClientResponse.HttpClientResponse) =>
  response.json.pipe(
    Effect.flatMap(decodeErrorBody),
    Effect.map(({ code }) => Option.fromUndefinedOr(code)),
    Effect.orElseSucceed(() => Option.none<string>()),
  );

// Only `Retry-After` in whole seconds states a wait; X-RateLimit-Requests-Reset is not read (decision 12). A wait that
// ends past the last date a phone can hold states no time, as a missing header does.
const retryAt = (response: HttpClientResponse.HttpClientResponse) =>
  Effect.gen(function* () {
    const header = response.headers[retryAfterHeader];
    if (header === undefined || !/^\d+$/.test(header.trim())) return Option.none<DateTime.Utc>();
    const now = yield* DateTime.now;
    return DateTime.make(DateTime.toEpochMillis(now) + Number(header.trim()) * 1000);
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
    const readRefusal = context.statusOnly === true ? Effect.succeedNone : readCode(response);
    if (status === 401) {
      const code = yield* readRefusal;
      return Option.contains(code, accountDeletedCode)
        ? { kind: 'not-allowed', reason: 'account-deleted', nextStep: 'none' }
        : { kind: 'signed-out', nextStep: 'sign-in-again' };
    }
    if (status === 403) {
      const code = yield* readRefusal;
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
    // (`mayHaveHappened`).
    if (status === 408) return tookTooLong;
    if (status === 429)
      return { kind: 'too-many-requests', nextStep: 'wait', retryAt: yield* retryAt(response) };
    if (status >= 400 && status < 500)
      return { kind: 'not-accepted', nextStep: context.userEntered ? 'try-again' : 'none' };
    if (status >= 500 && status < 600) return { kind: 'server-problem', nextStep: 'try-again' };
    return unreadable;
  });

/**
 * Decision 11, the one shared step: turns any error of a call into the failure the user is told. The end of the wait limit is told as `tookTooLong` by the caller.
 */
export const classify = (error: unknown, context: RequestContext): Effect.Effect<Failure> => {
  if (!HttpClientError.isHttpClientError(error)) {
    // Step 3: a success reply whose body does not decode.
    return Effect.succeed(unreadable);
  }
  const reason = error.reason;
  switch (reason._tag) {
    case 'TransportError':
      // Step 1: a timeout and a transport failure carry the same reason tag; the cause tells them apart.
      return Effect.succeed(Cause.isTimeoutError(reason.cause) ? tookTooLong : unreachable);
    case 'StatusCodeError':
      return fromFailureStatus(reason.response, context);
    // How the transport (`transport.ts`) reports an address it refused to send to.
    case 'InvalidUrlError':
      return Effect.succeed(addressNotAllowed);
    default:
      return Effect.succeed(unreadable);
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
