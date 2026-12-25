import { Cause, Clock, Duration, Effect, Option, Ref, Result, Stream } from 'effect';
import { readAccount } from '../client/account';
import { elapsedSince, type Outcome } from '../client/activity';
import { parseUrl } from '../client/api-root';
import { type Failure, tookTooLong } from '../client/failure';
import type { ServerSession } from '../client/server';
import {
  type Checked,
  check,
  type Place,
  type Problem,
  type Progress,
  setupLimit,
  stoppedAt,
} from '../client/server-check';
import { isAnswer } from './connection-status';

/** Where a running check of the connection stands: a step of the server's, or all three passed and the sign-in asked. */
export type CheckProgress = Exclude<Progress, { readonly _tag: 'Failed' }>;

/**
 * How a check of the connection ended:
 * - `Failed`: at a step of the server's, so the sign-in was not tested;
 * - `SignInNotAccepted`: the server is there, and `failure` is why the sign-in is not known to work. `signed-out` is one
 *   that ended, and `sign-in-unreadable` one the phone could not read, so nothing was sent;
 * - `Passed`: the server is there and accepted the sign-in.
 */
export type CheckEnd =
  | { readonly _tag: 'Failed'; readonly problem: Problem }
  | {
      readonly _tag: 'SignInNotAccepted';
      readonly checked: Checked;
      readonly failure: Failure;
    }
  | { readonly _tag: 'Passed'; readonly checked: Checked };

/** How the server's own steps ended. */
type ServerEnd = Exclude<CheckEnd, { readonly _tag: 'SignInNotAccepted' }>;

/** The least time the sign-in request has, even when the server never answers whether it is ready. */
const signInTime = Duration.seconds(3);

/** What a server that failed the check is known by, as a request's end says it; none when the app itself failed. */
const problemFinding = ({ reason }: Problem) => {
  switch (reason) {
    case 'unreachable':
      return Option.some('unreachable' as const);
    case 'timed-out':
      return Option.some('took-too-long' as const);
    case 'not-multica':
      return Option.some('unreadable' as const);
    case 'app-error':
      return Option.none();
    case 'downgrade':
    case 'forbidden-http':
    case 'moved':
    case 'too-many-redirects':
    case 'not-ready':
      return Option.some('server-problem' as const);
  }
};

/** What a check says of the server, as a request's end says it: none when the app itself failed. */
const findingOf = (end: CheckEnd): Option.Option<Outcome['end']> => {
  if (end._tag === 'Failed') return problemFinding(end.problem);
  if (end._tag === 'Passed') return Option.some('succeeded');
  const { kind } = end.failure;
  // The server answered the check, whatever became of the sign-in: the session tells of one that ended.
  if (kind === 'signed-out' || kind === 'sign-in-unreadable') return Option.some('succeeded');
  // Any other answer is no acceptance, and must not count as one.
  return Option.some(isAnswer(kind) ? 'server-problem' : kind);
};

/** The three steps of setup on the saved address, each told as it starts, then how they ended. */
const checkServer = (url: string, tell: (progress: CheckProgress) => Effect.Effect<void>) =>
  Effect.gen(function* () {
    const place = yield* Ref.make<Place>({ step: 'reach' });
    const broken = Effect.map(
      Ref.get(place),
      (at): ServerEnd => ({ _tag: 'Failed', problem: stoppedAt(at, 'app-error') }),
    );
    const saved = parseUrl(url);
    if (Result.isFailure(saved)) return yield* broken;
    const { root } = saved.success;
    const progress = check(root, { spare: signInTime }).pipe(
      // Everything else is sent to the saved address, so what is told of the server is told of that one, wherever it
      // redirected the check.
      Stream.map((now): Progress => {
        if (now._tag === 'Passed') return { ...now, checked: { ...now.checked, root } };
        if (now._tag === 'At') return now.step === 'identify' ? { ...now, root } : now;
        const { problem } = now;
        return problem.step === 'identify' ? { ...now, problem: { ...problem, root } } : now;
      }),
      Stream.tap((now) => {
        if (now._tag === 'Failed') return Effect.void;
        return Effect.andThen(now._tag === 'At' ? Ref.set(place, now) : Effect.void, tell(now));
      }),
    );
    return yield* Stream.runLast(progress).pipe(
      Effect.flatMap((last): Effect.Effect<ServerEnd> => {
        const end = Option.getOrUndefined(last);
        return end === undefined || end._tag === 'At' ? broken : Effect.succeed(end);
      }),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause) : broken,
      ),
    );
  });

/**
 * Checks the connection to the current server, whole, within `setupLimit`: the steps of setup, then one request under
 * the saved sign-in, sent only once they pass and never again after a refusal. It saves nothing, and what it finds
 * counts in the server's record as a request's end does, once it has ended: one that is stopped says nothing.
 */
export const checkConnection = (
  session: ServerSession,
  tell: (progress: CheckProgress) => Effect.Effect<void>,
) =>
  Effect.gen(function* () {
    const { activity } = session;
    const started = yield* Clock.monotonicTimeNanos;
    const server = yield* checkServer(session.url, tell);
    if (server._tag === 'Failed') {
      const finding = findingOf(server);
      if (Option.isSome(finding)) yield* activity.countFinding(finding.value);
      return server;
    }

    const left = Duration.subtract(setupLimit, yield* elapsedSince(started));
    const asked = yield* Effect.result(readAccount).pipe(
      Effect.timeoutOption(Duration.max(left, Duration.zero)),
    );
    const failure = Option.match(asked, {
      onNone: () => Option.some(tookTooLong),
      onSome: Result.match({
        onSuccess: () => Option.none<Failure>(),
        onFailure: ({ failure }) => Option.some(failure),
      }),
    });
    const end = Option.match(failure, {
      onNone: (): CheckEnd => server,
      onSome: (failure): CheckEnd => ({
        _tag: 'SignInNotAccepted',
        checked: server.checked,
        failure,
      }),
    });
    const finding = findingOf(end);
    // The request counted its own end, which says the same unless it was stopped at the limit or refused.
    const counted = Option.match(failure, {
      onNone: () => true,
      onSome: ({ kind }) => Option.isSome(asked) && Option.contains(finding, kind),
    });
    if (Option.isSome(finding) && !counted) yield* activity.countFinding(finding.value);
    return end;
  }).pipe(Effect.withSpan('connection.check'));
