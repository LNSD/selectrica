import { Clock, DateTime, Duration, Effect, Option, Queue, Stream } from 'effect';
import type { Failure } from '../client/failure';
import { heldAt } from '../client/retry';

/** When the lists the phone keeps, the workspaces, the agents, their tasks and the computers, load again on their own (prd-007). */
export const loadPolicy = {
  /** How long the app is away before a return loads a list again. */
  awayLimit: Duration.minutes(5),
  /**
   * The least time between the starts of two reloads of a workspace's list asked for by live events, so a burst costs
   * two requests: one at its first event and one for the rest.
   */
  reloadSpacing: Duration.seconds(1),
  /**
   * How long a workspace stays chosen after a switch before its lists load, so passing through several loads only the
   * one the person stops on. Its kept copy shows at once.
   */
  settleDelay: Duration.millis(400),
  /**
   * How often an open conversation loads while live updates do not run and its agent works or its last load failed.
   */
  unheardSpacing: Duration.seconds(10),
  /**
   * How long after a list of conversations arrived it still says what was known before of where the agents work, while
   * the answer about now is awaited.
   */
  workingLimit: Duration.seconds(2),
  /** How long a conversation waits for what the agent had written in a stopped reply before it shows without. */
  stoppedLimit: Duration.seconds(3),
  /**
   * How long after a failed reload the next one is sent while live updates run, doubling up to a cap, so a server in
   * trouble is not flooded. Nothing else may ask on a quiet workspace, and the list would stay out of date for good.
   */
  retry: { first: Duration.seconds(30), cap: Duration.minutes(5) },
} as const;

/** A list loads when whose it is changed, or when its sign-in became able to send requests; never without one. */
export const loadsOnArrival = ({
  changed,
  wasSignedIn,
  isSignedIn,
}: {
  readonly changed: boolean;
  readonly wasSignedIn: boolean;
  readonly isSignedIn: boolean;
}) => isSignedIn && (changed || !wasSignedIn);

/** How long to wait at `now` before asking again after `failure`: `wait`, or until the time the server states if later. */
export const retryDelay = (failure: Failure, wait: Duration.Duration, now: DateTime.Utc) =>
  Option.match(heldAt(failure, now), {
    onNone: () => wait,
    onSome: (until) => Duration.max(wait, DateTime.distance(now, until)),
  });

/** Runs `reload` for each ask, the starts at least `loadPolicy.reloadSpacing` apart. It never ends. */
export const reloadForAsks = <R>(
  asks: Queue.Dequeue<void>,
  reload: Effect.Effect<void, never, R>,
) =>
  Effect.gen(function* () {
    while (true) {
      yield* Queue.take(asks);
      const started = yield* Clock.currentTimeMillis;
      yield* reload;
      const spent = (yield* Clock.currentTimeMillis) - started;
      yield* Effect.sleep(Duration.millis(Duration.toMillis(loadPolicy.reloadSpacing) - spent));
    }
  });

/** Runs `again` while `due` holds, after the waits of `loadPolicy.retry`, which start over each time it comes to hold. */
export const retryWhile = (due: Stream.Stream<boolean>, again: Effect.Effect<void>) => {
  const retries = Effect.gen(function* () {
    let wait = loadPolicy.retry.first;
    while (true) {
      yield* Effect.sleep(wait);
      yield* again;
      wait = Duration.min(Duration.times(wait, 2), loadPolicy.retry.cap);
    }
  });
  return due.pipe(
    Stream.changes,
    Stream.switchMap((holds) => (holds ? Stream.fromEffect(retries) : Stream.empty)),
    Stream.runDrain,
  );
};
