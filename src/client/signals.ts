import { Clock, Context, Duration, Effect, Option, Ref, Stream } from 'effect';

/** What React Native's `AppState` reports: `inactive` only on iOS (adr-004 decision 21). */
export type AppPhase = 'active' | 'background' | 'inactive';

/**
 * The device's hints about the connection (adr-004 decision 21), given to the client so its logic is tested
 * without native code. A signal only cuts a wait; the client keeps its guaranteed bound without any.
 */
export class DeviceSignals extends Context.Service<
  DeviceSignals,
  {
    /** One element each time the network state changes. */
    readonly networkChanges: Stream.Stream<void>;
    /** Every change of the app's state. */
    readonly appPhases: Stream.Stream<AppPhase>;
  }
>()('client/DeviceSignals') {}

/** A move of the app between the background and the foreground (decision 23). */
export type AppMove = 'background' | 'return';

/**
 * The moves of the app: `background`, and `active` after a `background`. `inactive` does nothing, so an `active`
 * that follows only `inactive` is no return (decision 23).
 */
export const appMoves = (phases: Stream.Stream<AppPhase>): Stream.Stream<AppMove> =>
  phases.pipe(
    Stream.mapAccum(
      () => false,
      (away, phase): readonly [boolean, ReadonlyArray<AppMove>] => {
        if (phase === 'background') return [true, away ? [] : ['background']];
        if (phase === 'active' && away) return [false, ['return']];
        return [away, []];
      },
    ),
  );

/** One element for each return to the foreground after at least `limit` in the background. */
export const returnsAfter = (
  phases: Stream.Stream<AppPhase>,
  limit: Duration.Duration,
): Stream.Stream<void> =>
  Stream.unwrap(
    Effect.map(Ref.make(Option.none<number>()), (since) =>
      appMoves(phases).pipe(
        Stream.mapEffect((move) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            if (move === 'background') {
              yield* Ref.set(since, Option.some(now));
              return false;
            }
            const at = yield* Ref.getAndSet(since, Option.none());
            return Option.exists(at, (from) => now - from >= Duration.toMillis(limit));
          }),
        ),
        Stream.filter((late) => late),
        Stream.map((): void => undefined),
      ),
    ),
  );
