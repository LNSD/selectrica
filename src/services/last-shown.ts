import {
  Cause,
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
  SubscriptionRef,
} from 'effect';
import { appMoves, DeviceSignals } from '../client/signals';
import { AutopilotList } from './autopilots';
import { Environments } from './environment/environments';
import { loadPolicy } from './load-policy';
import { type Place, placeKey } from './workspace-list';

/** The time as the phone keeps it (adr-014 decision 15), in a record of its own beside the autopilots' copy. */
const Kept = Schema.Struct({ loadedAt: Schema.Number });
const recordKey = 'autopilots-last-shown';

export interface Shown {
  /**
   * For each place, by `placeKey`, when the autopilots its list last showed had loaded: none when it was never shown,
   * and no entry until the phone's record has been read.
   */
  readonly times: ReadonlyMap<string, Option.Option<number>>;
  /** When the app left the front, undefined while it is there. */
  readonly leftAt: number | undefined;
  /** How often the person came back after the away limit, each of which begins a new visit to an open list. */
  readonly returns: number;
}

export class LastShown extends Context.Service<
  LastShown,
  {
    readonly shown: Stream.Stream<Shown>;
    /**
     * The list of `place` that loaded at `loadedAt` is on the screen, before the person. It is saved after the caller
     * leaves too, unless the place's data was cleared.
     */
    readonly record: (place: Place, loadedAt: number) => Effect.Effect<void>;
  }
>()('last-shown/LastShown') {}

/** When each workspace's autopilots were last shown, kept across restarts so that what ran since is still marked. */
export const layer = Layer.effect(
  LastShown,
  Effect.gen(function* () {
    const signals = yield* DeviceSignals;
    const environments = yield* Environments;
    const autopilots = yield* AutopilotList;
    const scope = yield* Effect.scope;
    const state = yield* SubscriptionRef.make<Shown>({
      times: new Map(),
      leftAt: undefined,
      returns: 0,
    });
    const recordsOf = ({ owner, workspace, generation }: Place) =>
      environments.records(
        { environment: owner.environment, account: { id: owner.account, workspace, generation } },
        Kept,
      );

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

    // Reads each place's record once, when its list first shows. One that cannot be read counts as never shown.
    yield* Effect.forkScoped(
      autopilots.view.pipe(
        Stream.filter((view) => view.status === 'ready'),
        Stream.changesWith((a, b) => placeKey(a) === placeKey(b)),
        Stream.runForEach((place) =>
          Effect.gen(function* () {
            const key = placeKey(place);
            if ((yield* SubscriptionRef.get(state)).times.has(key)) return;
            const kept = yield* recordsOf(place)
              .get(recordKey)
              .pipe(Effect.orElseSucceed(() => Option.none<typeof Kept.Type>()));
            const time = Option.map(kept, ({ loadedAt }) => loadedAt);
            yield* SubscriptionRef.update(state, (held) => ({
              ...held,
              times: new Map([[key, time], ...held.times]),
            }));
          }),
        ),
      ),
    );

    const save = (place: Place, loadedAt: number) => {
      const records = recordsOf(place);
      return Effect.andThen(
        records.set(recordKey, { loadedAt }),
        records.removeSetAside(recordKey),
      ).pipe(
        Effect.catch((failure) =>
          Effect.logError('last shown time not stored', Cause.fail(failure)).pipe(
            Effect.annotateLogs('operation', `${recordKey}.store`),
          ),
        ),
      );
    };

    return LastShown.of({
      shown: SubscriptionRef.changes(state),
      record: (place, loadedAt) =>
        Effect.gen(function* () {
          const key = placeKey(place);
          const isNew = yield* SubscriptionRef.modify(state, (held): [boolean, Shown] =>
            Option.contains(held.times.get(key) ?? Option.none(), loadedAt)
              ? [false, held]
              : [true, { ...held, times: new Map(held.times).set(key, Option.some(loadedAt)) }],
          );
          if (isNew) yield* Effect.forkIn(save(place, loadedAt), scope);
        }).pipe(Effect.uninterruptible),
    });
  }),
);
