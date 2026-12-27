import { DateTime, Effect, Option, Queue, Stream, SubscriptionRef } from 'effect';
import type { ClientFailure, Failure } from '../client/failure';
import { LiveConnection } from '../client/live';
import { canTryAgain, heldAt } from '../client/retry';
import { DeviceSignals, networkReturns, returnsAfter } from '../client/signals';
import { LiveEvents } from './live-events';
import { loadPolicy, reloadForAsks, retryWhile } from './load-policy';
import { type ListView, placeKey } from './workspace-list';

/** How the load of one part of a page stands, beside what the part holds. */
export interface PageLoad {
  readonly loading: boolean;
  readonly failure: Option.Option<Failure>;
  /** The time a refusal stated, after a tap that it held back. */
  readonly heldUntil: Option.Option<DateTime.Utc>;
}

/** As a page opens: a load is about to run. */
export const pageOpens: PageLoad = {
  loading: true,
  failure: Option.none(),
  heldUntil: Option.none(),
};

/** What tells one part of a page from another. */
interface PagePart<H, R> {
  /** The place whose data the page shows, as `placeKey` names it. */
  readonly place: string;
  /** The list the page was opened from: it says which place is shown, and whether the server answers. */
  readonly list: Stream.Stream<ListView<unknown>>;
  readonly held: SubscriptionRef.SubscriptionRef<H>;
  /** Whether nothing was loaded yet, so the part loads as soon as it can. */
  readonly isMissing: (held: H) => boolean;
  /** The live events after which it may differ. */
  readonly events: Stream.Stream<unknown>;
  /** Loads it; the result is what to hold of it now. */
  readonly read: Effect.Effect<Partial<H>, ClientFailure, R>;
}

/**
 * Keeps one part of a page current for as long as its scope is open, which is while the page shows it: closing the page
 * stops what is being read, so a late reply reaches no other page.
 *
 * It loads once the place shown is this one with a sign-in that can send requests, again after an event, and when the
 * connection, the network or the person returns, and after a failure while live updates run or once the list has loaded
 * again. The result is the person's own try, which dials for live updates too.
 */
export const keepLoaded = <H extends PageLoad, R>({
  place,
  list,
  held,
  isMissing,
  events,
  read,
}: PagePart<H, R>) =>
  Effect.gen(function* () {
    const live = yield* LiveEvents;
    const connection = yield* LiveConnection;
    const signals = yield* DeviceSignals;

    const update = (change: Partial<PageLoad>) =>
      SubscriptionRef.update(held, (now) => ({ ...now, ...change }));
    // Holds one waiting ask at most, so a burst during a load costs one more.
    const asks = yield* Queue.sliding<void>(1);
    const ask = Effect.asVoid(Queue.offer(asks, undefined));

    /** Whether this place is still the one shown and can send requests, and whether its list failed to load. */
    const standing = Stream.map(list, (shown) => ({
      canLoad: shown.status === 'ready' && placeKey(shown) === place && shown.owner.signedIn,
      listFailed: shown.status === 'ready' && Option.isSome(shown.failure),
    })).pipe(
      Stream.changesWith((a, b) => a.canLoad === b.canLoad && a.listFailed === b.listFailed),
    );
    const canLoad = Stream.runHead(standing).pipe(Effect.map(Option.exists((now) => now.canLoad)));

    /** The time the last refusal still holds a load until. */
    const holdNow = Effect.gen(function* () {
      const { failure } = yield* SubscriptionRef.get(held);
      return heldAt(Option.getOrUndefined(failure), yield* DateTime.now);
    });

    const load = Effect.gen(function* () {
      const hold = yield* holdNow;
      if (Option.isSome(hold))
        yield* Effect.sleep(DateTime.distance(yield* DateTime.now, hold.value));
      if (!(yield* canLoad)) return yield* update({ loading: false });
      yield* Queue.clear(asks);
      yield* update({ loading: true, heldUntil: Option.none() });
      const result = yield* Effect.result(read);
      if (result._tag === 'Failure')
        return yield* update({ loading: false, failure: Option.some(result.failure.failure) });
      yield* SubscriptionRef.update(held, (now) => ({
        ...now,
        ...result.success,
        loading: false,
        failure: Option.none(),
      }));
    });

    // A tap that came during a load waits no longer than a live event would.
    yield* Effect.forkScoped(reloadForAsks(asks, load));

    yield* Effect.forkScoped(
      Stream.runForEach(standing, (now) =>
        Effect.gen(function* () {
          if (!now.canLoad) return yield* update({ loading: false });
          const shown = yield* SubscriptionRef.get(held);
          if (isMissing(shown) || (!now.listFailed && Option.isSome(shown.failure))) yield* ask;
        }),
      ),
    );
    yield* Effect.forkScoped(
      Stream.runForEach(
        Stream.mergeAll(
          [
            Stream.map(events, () => undefined),
            Stream.map(live.accepted, () => undefined),
            networkReturns(signals.networkChanges),
            returnsAfter(signals.appPhases, loadPolicy.awayLimit),
          ],
          { concurrency: 'unbounded' },
        ),
        () => ask,
      ),
    );
    yield* Effect.forkScoped(
      retryWhile(
        Stream.zipLatestWith(
          SubscriptionRef.changes(held),
          connection.changes,
          ({ failure }, state) =>
            Option.exists(failure, canTryAgain) &&
            Option.exists(state, ({ state }) => state === 'running'),
        ),
        ask,
      ),
    );

    return Effect.gen(function* () {
      yield* connection.reconnectNow;
      const hold = yield* holdNow;
      if (Option.isSome(hold)) yield* update({ heldUntil: hold });
      else {
        yield* update({ loading: true });
        yield* ask;
      }
    });
  });
