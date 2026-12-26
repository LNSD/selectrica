import { Clock, Context, Duration, Effect, Layer, Stream, SubscriptionRef } from 'effect';
import { appMoves, DeviceSignals } from '../client/signals';
import { loadPolicy } from './load-policy';
import { type Place, placeKey } from './workspace-list';

export interface Shown {
  /** For each place, by `placeKey`, when the autopilots its list last showed had loaded. */
  readonly times: ReadonlyMap<string, number>;
  /** When the app left the front, undefined while it is there. */
  readonly leftAt: number | undefined;
  /** How often the person came back after the away limit, each of which begins a new visit to an open list. */
  readonly returns: number;
}

export class LastShown extends Context.Service<
  LastShown,
  {
    readonly shown: Stream.Stream<Shown>;
    /** The list of `place` that loaded at `loadedAt` is on the screen, before the person. */
    readonly record: (place: Place, loadedAt: number) => Effect.Effect<void>;
  }
>()('last-shown/LastShown') {}

/**
 * Held only while the app runs: what the phone stores is adr-014 decision 15's to say, and it does not name these
 * times.
 */
export const layer = Layer.effect(
  LastShown,
  Effect.gen(function* () {
    const signals = yield* DeviceSignals;
    const state = yield* SubscriptionRef.make<Shown>({
      times: new Map(),
      leftAt: undefined,
      returns: 0,
    });
    // One change says both that the app is back and that a visit begins, so no list is recorded between the two.
    yield* Effect.forkScoped(
      Stream.runForEach(appMoves(signals.appPhases), (move) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          SubscriptionRef.update(state, ({ times, leftAt = now, returns }): Shown => {
            if (move === 'background') return { times, leftAt: now, returns };
            const wasLong = now - leftAt >= Duration.toMillis(loadPolicy.awayLimit);
            return { times, leftAt: undefined, returns: wasLong ? returns + 1 : returns };
          }),
        ),
      ),
    );
    return {
      shown: SubscriptionRef.changes(state),
      record: (place, loadedAt) =>
        SubscriptionRef.update(state, (held) => ({
          ...held,
          times: new Map(held.times).set(placeKey(place), loadedAt),
        })),
    };
  }),
);
