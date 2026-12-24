import { DateTime, Effect, Fiber, FiberMap, Option, Ref } from 'effect';
import type { Failure } from '../client/failure';
import { heldAt } from '../client/retry';

/** A refusal for too many requests whose stated time is still ahead. */
interface Hold {
  readonly failure: Failure;
  readonly until: DateTime.Utc;
}

/** What asking for a load came to: one runs, the server's stated time holds it, or no request can be sent. */
export type LoadStart =
  | { readonly status: 'running'; readonly load: Fiber.Fiber<void> }
  | { readonly status: 'held'; readonly until: DateTime.Utc }
  | { readonly status: 'none' };

/**
 * The loads a service shares between everyone who asks: one at a time for each key. A load runs in the service's scope,
 * so it goes on when the screen that asked closes or asks again, and it ends with the service.
 *
 * It also keeps how the last load of each key ended, so a refusal holds the next one until the server's stated time
 * (adr-004 decision 12) even after its key left the screen and came back.
 */
export const makeSharedLoads = Effect.gen(function* () {
  const running = yield* FiberMap.make<string, void, never>();
  const failures = yield* Ref.make<ReadonlyMap<string, Option.Option<Failure>>>(new Map());
  /** Records how a load of `key` ended, before that is shown. */
  const loadEnded = (key: string, failure: Option.Option<Failure>) =>
    Ref.update(failures, (all) => new Map(all).set(key, failure));
  /** What holds a load of `key` now, none from the stated time on. */
  const holdOn = (key: string): Effect.Effect<Option.Option<Hold>> =>
    Effect.gen(function* () {
      const failure = Option.flatten(Option.fromUndefinedOr((yield* Ref.get(failures)).get(key)));
      const now = yield* DateTime.now;
      return Option.flatMap(failure, (failure) =>
        Option.map(heldAt(failure, now), (until) => ({ failure, until })),
      );
    });
  /** Ends every hold: the refusals were of a sign-in since replaced. */
  const releaseHolds = Ref.set(failures, new Map());
  /** The load running for `key`, if any. */
  const runningLoad = (key: string): Effect.Effect<Option.Option<Fiber.Fiber<void>>> =>
    FiberMap.get(running, key);
  /** Starts `load` for `key` and returns it, or returns the load already running for that key. */
  const shareLoad = (key: string, load: Effect.Effect<void>): Effect.Effect<Fiber.Fiber<void>> =>
    Effect.uninterruptible(
      Effect.flatMap(
        runningLoad(key),
        Option.match({
          onSome: (fiber) => Effect.succeed(fiber),
          onNone: () => FiberMap.run(running, key, load),
        }),
      ),
    );
  return { runningLoad, shareLoad, loadEnded, holdOn, releaseHolds };
});

/**
 * Starts a load, or finds the one running, and waits for its end; returns at once when none can start. The result is
 * the time until which nothing is sent, when the server's stated time holds the load.
 */
export const joinLoad = (
  startLoad: Effect.Effect<LoadStart>,
): Effect.Effect<Option.Option<DateTime.Utc>> =>
  Effect.flatMap(startLoad, (start) => {
    switch (start.status) {
      case 'running':
        return Effect.as(Fiber.await(start.load), Option.none());
      case 'held':
        return Effect.succeedSome(start.until);
      case 'none':
        return Effect.succeedNone;
    }
  });
