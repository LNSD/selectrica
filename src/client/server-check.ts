import {
  Cause,
  Clock,
  Data,
  Duration,
  Effect,
  Exit,
  Option,
  Queue,
  Ref,
  Result,
  Schema,
  Stream,
} from 'effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import type * as HttpClientResponse from 'effect/http/HttpClientResponse';
import { type CheckEnd, elapsedSince, type RequestName, timed } from './activity';
import {
  type ApiRoot,
  absoluteFrom,
  httpAllowedAt,
  parseUrl,
  redirectStatuses,
  rootText,
} from './api-root';
import { capabilityNames, ServerConfig, type Support, supportOf } from './capabilities';
import { recordRejection } from './evidence';
import { NoRedirectClient } from './no-redirect';
import { recordRequest } from './record-request';
import { Server } from './server';

/** The steps a check shows, in order (prd-007, "Connect and sign in"). */
export const stepIds = ['reach', 'secure', 'identify'] as const;
export type StepId = (typeof stepIds)[number];

/** Where a check stands. The last step has the final address after redirects, whose security the one before it told. */
export type Place =
  | { readonly step: Exclude<StepId, 'identify'> }
  | { readonly step: 'identify'; readonly root: ApiRoot };

/** Why a check failed, by the step that failed. */
export type Problem =
  | { readonly step: 'reach'; readonly reason: 'timed-out' }
  | {
      readonly step: 'reach';
      readonly reason: 'unreachable';
      /** For an HTTPS address, which other causes the screen names; the transport does not tell them apart. */
      readonly https?: 'certificate' | 'certificate-or-http';
    }
  | {
      readonly step: 'secure';
      readonly reason:
        | 'downgrade'
        | 'forbidden-http'
        | 'moved'
        | 'too-many-redirects'
        | 'timed-out';
    }
  | {
      readonly step: 'identify';
      readonly root: ApiRoot;
      readonly reason: 'not-multica' | 'not-ready' | 'timed-out';
    }
  /** A defect of the app ended the check at this step, so it says nothing about the server. */
  | (Place & { readonly reason: 'app-error' });

/** The problem of a check that was stopped where it stood. */
export const stoppedAt = (place: Place, reason: 'timed-out' | 'app-error'): Problem =>
  place.step === 'identify'
    ? { step: place.step, root: place.root, reason }
    : { step: place.step, reason };

/** A server that passed: the final address after redirects, the version it reports and what it declares. */
export interface Checked {
  readonly root: ApiRoot;
  readonly version: Option.Option<string>;
  readonly supports: Support;
}

/** What a running check has reached: the step under way, then the server checked or the step that failed. */
export type Progress =
  | ({ readonly _tag: 'At' } & Place)
  | { readonly _tag: 'Passed'; readonly checked: Checked }
  | { readonly _tag: 'Failed'; readonly problem: Problem };

class SetupFailed extends Data.TaggedError('SetupFailed')<{ readonly problem: Problem }> {}

/** The whole check, redirects included, ends within this (adr-004 decision 1). */
export const setupLimit = Duration.seconds(10);
const maxRedirects = 5;
const configPath = '/api/config';

/**
 * Where a redirect's `Location` leads from `from`, or the reason it is refused before anything is sent there: a
 * downgrade from HTTPS, a plain-HTTP target HTTP is not permitted to, or a changed path (adr-004 decision 1).
 */
const redirectTarget = (from: ApiRoot, location: string): Result.Result<ApiRoot, Problem> => {
  const absolute = absoluteFrom(from, location);
  if (from.scheme === 'https' && /^http:/i.test(absolute))
    return Result.fail({ step: 'secure', reason: 'downgrade' });
  const parsed = parseUrl(absolute);
  if (Result.isFailure(parsed))
    return Result.fail({
      step: 'secure',
      reason: parsed.failure === 'http-not-allowed' ? 'forbidden-http' : 'moved',
    });
  const targetPath = parsed.success.path.replace(/[?#].*$/, '');
  return targetPath === configPath
    ? Result.succeed(parsed.success.root)
    : Result.fail({ step: 'secure', reason: 'moved' });
};

/**
 * Sends one `GET` of the check and adds its entry to the record. A reply of any status is the check's to judge, so the
 * entry ends at the reply's headers and nothing here waits for its body.
 */
const send = (name: RequestName, request: HttpClientRequest.HttpClientRequest) =>
  Effect.gen(function* () {
    const { activity } = yield* (yield* Server).current;
    const client = yield* NoRedirectClient;
    return yield* recordRequest(
      activity,
      name,
      { userEntered: true, statusOnly: true },
      (noteTries) =>
        client
          .pipe(
            HttpClient.filterStatus((status) => status < 400),
            noteTries,
          )
          .execute(request),
    ).pipe(
      Effect.catchReason('HttpClientError', 'StatusCodeError', ({ response }) =>
        Effect.succeed(response),
      ),
    );
  });

/**
 * Asks the root for the configuration that shows it is Multica, before the server is chosen.
 *
 * @server since Multica v0.2.0
 */
const askConfig = (root: ApiRoot) =>
  send('check server address', HttpClientRequest.get(`${rootText(root)}${configPath}`));

/**
 * Asks the root whether it is ready.
 *
 * @server since Multica v0.2.16
 */
const askReadiness = (root: ApiRoot) =>
  send('check server readiness', HttpClientRequest.get(`${rootText(root)}/readyz`));

/**
 * Asks for the configuration, following each redirect in this code after checking where it leads, so nothing is sent
 * to a refused target.
 */
const follow = (root: ApiRoot, onResponse: Effect.Effect<void>) =>
  Effect.gen(function* () {
    let current = root;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const response = yield* askConfig(current).pipe(
        Effect.mapError(
          () =>
            new SetupFailed({
              problem:
                current.scheme === 'http'
                  ? { step: 'reach', reason: 'unreachable' }
                  : {
                      step: 'reach',
                      reason: 'unreachable',
                      https: httpAllowedAt(current) ? 'certificate-or-http' : 'certificate',
                    },
            }),
        ),
      );
      yield* onResponse;
      const location = response.headers.location;
      if (!redirectStatuses.has(response.status) || location === undefined)
        return { root: current, response };
      const next = redirectTarget(current, location);
      if (Result.isFailure(next)) return yield* new SetupFailed({ problem: next.failure });
      current = next.success;
    }
    return yield* new SetupFailed({ problem: { step: 'secure', reason: 'too-many-redirects' } });
  });

const decodeConfig = Schema.decodeUnknownEffect(ServerConfig, { errors: 'all' });

/**
 * The reply of `GET /readyz`: only its `status` is read.
 *
 * @server since Multica v0.2.16
 */
const ReadinessReply = Schema.Struct({ status: Schema.String });
const decodeReadiness = Schema.decodeUnknownEffect(ReadinessReply);

/**
 * Whether the server is Multica: `GET /api/config` answers `200` with a reply the client's `ServerConfig` decodes,
 * carrying at least one of the declared `*_supported` flags. Gives those flags, and the version when it reports one.
 *
 * Checked against Multica v0.15.0 and v0.17.0: both send all seven flags on every reply (recorded as OUT-001 at
 * both). `server_version` is not required, since Multica Cloud and unstamped builds omit it, and `/healthz` or
 * `/readyz` are not used, since they are the readiness handler and many other servers answer them with `ok`.
 */
const identify = (
  root: ApiRoot,
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<Omit<Checked, 'root'>, SetupFailed> =>
  Effect.gen(function* () {
    const notMultica = new SetupFailed({
      problem: { step: 'identify', root, reason: 'not-multica' },
    });
    if (response.status !== 200) return yield* notMultica;
    const config = yield* Effect.flatMap(response.json, decodeConfig).pipe(
      Effect.tapError(recordRejection),
      Effect.mapError(() => notMultica),
    );
    if (!capabilityNames.some((name) => config[name] !== undefined)) return yield* notMultica;
    return {
      version: Option.filter(
        Option.fromUndefinedOr(config.server_version),
        (version) => version !== '',
      ),
      supports: supportOf(config),
    };
  });

/** A readiness answer: only an explicit `503` that is not `ok` counts as unready (adr-004 decision 1). */
export type Readiness = 'ready' | 'not-ready' | 'unknown';

/**
 * One `GET /readyz` at the root, following no redirect. `200` with `status: "ok"` is ready; `503` with another
 * status is not; anything else, a reply that does not decode or a failure to connect included, is not an explicit
 * answer. Checked against Multica v0.15.0 and v0.17.0, recorded as OUT-024 and OUT-025 at both.
 */
export const readReadiness = (
  root: ApiRoot,
): Effect.Effect<Readiness, never, NoRedirectClient | Server> =>
  Effect.gen(function* () {
    const response = yield* askReadiness(root);
    const { status } = yield* Effect.flatMap(response.json, decodeReadiness);
    if (response.status === 200 && status === 'ok') return 'ready';
    if (response.status === 503 && status !== 'ok') return 'not-ready';
    return 'unknown';
  }).pipe(
    Effect.orElseSucceed((): Readiness => 'unknown'),
    Effect.scoped,
  );

/**
 * Checks a server before anything else is sent to it: reachability, connection security, then Multica identity
 * and readiness, all within `setupLimit` (adr-004 decision 1). It sends no credential. Each step is emitted as it
 * starts, then the outcome, and the record gets one entry for it. Interrupting the stream, as an edit or a cancel
 * does, stops the request in flight.
 *
 * `spare` is time of the limit that the wait for readiness leaves unused, for a caller with a request still to send: a
 * server that never answers it would otherwise take all of it.
 */
export const check = (
  root: ApiRoot,
  { spare = Duration.zero }: { readonly spare?: Duration.Duration } = {},
): Stream.Stream<Progress, never, NoRedirectClient | Server> =>
  Stream.callback<Progress, never, NoRedirectClient | Server>((queue) =>
    Effect.gen(function* () {
      const place = yield* Ref.make<Place>({ step: 'reach' });
      const enter = (next: Place) =>
        Effect.andThen(Ref.set(place, next), Queue.offer(queue, { _tag: 'At', ...next }));
      const started = yield* Clock.monotonicTimeNanos;

      const identified = Effect.gen(function* () {
        yield* enter({ step: 'reach' });
        const { root: final, response } = yield* follow(root, enter({ step: 'secure' }));
        yield* enter({ step: 'identify', root: final });
        return { root: final, ...(yield* identify(final, response)) };
      }).pipe(
        Effect.timeoutOrElse({
          duration: setupLimit,
          orElse: () =>
            Effect.flatMap(Ref.get(place), (at) =>
              Effect.fail(new SetupFailed({ problem: stoppedAt(at, 'timed-out') })),
            ),
        }),
      );

      const outcome = yield* Effect.gen(function* () {
        const checked = yield* identified;
        // Readiness has only what is left of the limit and its own timeout, outside the one above: at the deadline the
        // check passes, since only an explicit answer fails it.
        const left = Duration.subtract(
          Duration.subtract(setupLimit, spare),
          yield* elapsedSince(started),
        );
        const readiness = yield* Effect.timeoutOption(
          readReadiness(checked.root),
          Duration.max(left, Duration.zero),
        );
        if (Option.contains(readiness, 'not-ready'))
          return yield* new SetupFailed({
            problem: { step: 'identify', root: checked.root, reason: 'not-ready' },
          });
        const passed: Progress = { _tag: 'Passed', checked };
        return passed;
      }).pipe(
        Effect.scoped,
        // The step and reason a failed check stopped at, beside its duration.
        Effect.tapError(({ problem }) =>
          Effect.annotateCurrentSpan({
            'setup.step': problem.step,
            'setup.reason': problem.reason,
          }),
        ),
        timed((exit, times) =>
          Effect.gen(function* () {
            const { activity } = yield* (yield* Server).current;
            const problem = Exit.isSuccess(exit)
              ? Option.none<Problem>()
              : Option.map(Cause.findErrorOption(exit.cause), (failed) => failed.problem);
            const endWithoutProblem = (): CheckEnd => {
              if (Exit.isSuccess(exit)) return 'passed';
              return Cause.hasInterruptsOnly(exit.cause) ? 'cancelled' : 'app-error';
            };
            yield* activity.add({
              _tag: 'ServerCheck',
              ...times,
              step: Option.isSome(problem) ? problem.value.step : (yield* Ref.get(place)).step,
              end: Option.match(problem, {
                onNone: endWithoutProblem,
                onSome: ({ reason }) => reason,
              }),
            });
          }),
        ),
        Effect.withSpan('setup.check'),
        Effect.catchTag('SetupFailed', ({ problem }) =>
          Effect.succeed<Progress>({ _tag: 'Failed', problem }),
        ),
      );
      yield* Queue.offer(queue, outcome);
      yield* Queue.end(queue);
    }),
  );
