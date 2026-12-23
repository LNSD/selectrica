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
import { HttpClient, HttpClientRequest, type HttpClientResponse } from 'effect/http';
import { type RequestName, timed } from '../../client/activity';
import { capabilityNames, ServerConfig } from '../../client/capabilities';
import { recordRejection } from '../../client/evidence';
import { recordRequest } from '../../client/record-request';
import { Server } from '../../client/server';
import { type ApiRoot, httpAllowedAt, parseUrl, rootText } from './address';

/** The steps a check shows, in order (prd-007, "Connect and sign in"). */
export const stepIds = ['reach', 'secure', 'identify'] as const;
export type StepId = (typeof stepIds)[number];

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
  | { readonly step: 'identify'; readonly reason: 'not-multica' | 'not-ready' | 'timed-out' };

/** A server that passed: the final address after redirects and the version it reports. */
export interface Checked {
  readonly root: ApiRoot;
  readonly version: Option.Option<string>;
}

/** What a running check has reached: the step under way, then the server checked or the step that failed. */
export type Progress =
  | { readonly _tag: 'At'; readonly step: StepId }
  | { readonly _tag: 'Passed'; readonly checked: Checked }
  | { readonly _tag: 'Failed'; readonly problem: Problem };

class SetupFailed extends Data.TaggedError('SetupFailed')<{ readonly problem: Problem }> {}

/** The whole check, redirects included, ends within this (adr-004 decision 1). */
export const setupLimit = Duration.seconds(10);
const maxRedirects = 5;
const redirectStatuses: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * Where a redirect's `Location` leads from `from`, or the reason it is refused before anything is sent there: a
 * downgrade from HTTPS, a plain-HTTP target HTTP is not permitted to, or a changed path (adr-004 decision 1).
 */
export const redirectTarget = (
  from: ApiRoot,
  path: string,
  location: string,
): Result.Result<ApiRoot, Problem> => {
  const absolute = location.startsWith('//')
    ? `${from.scheme}:${location}`
    : location.startsWith('/')
      ? `${rootText(from)}${location}`
      : location;
  if (from.scheme === 'https' && /^http:/i.test(absolute))
    return Result.fail({ step: 'secure', reason: 'downgrade' });
  const parsed = parseUrl(absolute);
  if (Result.isFailure(parsed))
    return Result.fail({
      step: 'secure',
      reason: parsed.failure === 'http-not-allowed' ? 'forbidden-http' : 'moved',
    });
  const targetPath = parsed.success.path.replace(/[?#].*$/, '');
  return targetPath === path
    ? Result.succeed(parsed.success.root)
    : Result.fail({ step: 'secure', reason: 'moved' });
};

/**
 * Sends one `GET` of the check and adds its entry to the record. A reply of any status is the check's to judge, so the
 * entry ends at the reply's headers and nothing here waits for its body.
 */
const get = (name: RequestName, url: string) =>
  Effect.gen(function* () {
    const { activity } = yield* (yield* Server).current;
    const client = yield* HttpClient.HttpClient;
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
          .execute(HttpClientRequest.get(url)),
    ).pipe(
      Effect.catch((error) =>
        error.reason._tag === 'StatusCodeError'
          ? Effect.succeed(error.reason.response)
          : Effect.fail(error),
      ),
    );
  });

/**
 * Sends `GET path` to the root, following each redirect in this code after checking where it leads, so nothing is
 * sent to a refused target. The client given must not follow redirects itself.
 */
const follow = (root: ApiRoot, path: string, onResponse: Effect.Effect<void>) =>
  Effect.gen(function* () {
    let current = root;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const response = yield* get('check server address', `${rootText(current)}${path}`).pipe(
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
      const next = redirectTarget(current, path, location);
      if (Result.isFailure(next)) return yield* new SetupFailed({ problem: next.failure });
      current = next.success;
    }
    return yield* new SetupFailed({ problem: { step: 'secure', reason: 'too-many-redirects' } });
  });

const decodeConfig = Schema.decodeUnknownEffect(ServerConfig, { errors: 'all' });
const ReadinessReply = Schema.Struct({ status: Schema.String });
const decodeReadiness = Schema.decodeUnknownEffect(ReadinessReply);

/**
 * Whether the server is Multica: `GET /api/config` answers `200` with a reply the client's `ServerConfig` decodes,
 * carrying at least one of the declared `*_supported` flags. The version it reports, when it reports one.
 *
 * Checked against Multica v0.15.0 and v0.17.0: both send all seven flags on every reply (recorded as OUT-001 at
 * both). `server_version` is not required, since Multica Cloud and unstamped builds omit it, and `/healthz` or
 * `/readyz` are not used, since they are the readiness handler and many other servers answer them with `ok`.
 */
const identify = (
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<Option.Option<string>, SetupFailed> =>
  Effect.gen(function* () {
    const notMultica = new SetupFailed({ problem: { step: 'identify', reason: 'not-multica' } });
    if (response.status !== 200) return yield* notMultica;
    const config = yield* Effect.flatMap(response.json, decodeConfig).pipe(
      Effect.tapError(recordRejection),
      Effect.mapError(() => notMultica),
    );
    if (!capabilityNames.some((name) => config[name] !== undefined)) return yield* notMultica;
    return Option.filter(
      Option.fromUndefinedOr(config.server_version),
      (version) => version !== '',
    );
  });

/** A readiness answer: only an explicit `503` that is not `ok` counts as unready (adr-004 decision 1). */
export type Readiness = 'ready' | 'not-ready' | 'unknown';

/**
 * One `GET /readyz` at the root, following no redirect. `200` with `status: "ok"` is ready; `503` with another
 * status is not; anything else, a reply that does not decode or a failure to connect included, is not an explicit
 * answer. Checked against Multica v0.15.0 and v0.17.0, recorded as OUT-024 and OUT-025 at both.
 *
 * @server since Multica v0.2.16
 */
export const readReadiness = (
  root: string,
): Effect.Effect<Readiness, never, HttpClient.HttpClient | Server> =>
  Effect.gen(function* () {
    const response = yield* get('check server readiness', `${root}/readyz`);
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
 * @server `GET /api/config` since Multica v0.2.0
 */
export const check = (
  root: ApiRoot,
): Stream.Stream<Progress, never, HttpClient.HttpClient | Server> =>
  Stream.callback<Progress, never, HttpClient.HttpClient | Server>((queue) =>
    Effect.gen(function* () {
      const step = yield* Ref.make<StepId>('reach');
      const enter = (next: StepId) =>
        Effect.andThen(Ref.set(step, next), Queue.offer(queue, { _tag: 'At', step: next }));
      const started = yield* Clock.currentTimeMillis;

      const outcome = yield* Effect.gen(function* () {
        yield* enter('reach');
        const { root: final, response } = yield* follow(root, '/api/config', enter('secure'));
        yield* enter('identify');
        const version = yield* identify(response);
        // Readiness only: if the deadline comes first, the check passes, since only an explicit answer fails it.
        const elapsed = (yield* Clock.currentTimeMillis) - started;
        const left = Duration.millis(Math.max(0, Duration.toMillis(setupLimit) - elapsed));
        const readiness = yield* Effect.timeoutOption(readReadiness(rootText(final)), left);
        if (Option.contains(readiness, 'not-ready'))
          return yield* new SetupFailed({ problem: { step: 'identify', reason: 'not-ready' } });
        const passed: Progress = { _tag: 'Passed', checked: { root: final, version } };
        return passed;
      }).pipe(
        Effect.scoped,
        Effect.timeoutOrElse({
          duration: setupLimit,
          orElse: () =>
            Effect.flatMap(Ref.get(step), (at) => {
              const problem: Problem = { step: at, reason: 'timed-out' };
              return Effect.fail(new SetupFailed({ problem }));
            }),
        }),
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
            yield* activity.add({
              _tag: 'ServerCheck',
              ...times,
              step: Option.isSome(problem) ? problem.value.step : yield* Ref.get(step),
              end: Option.match(problem, {
                onNone: () => (Exit.isSuccess(exit) ? 'passed' : 'cancelled'),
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
