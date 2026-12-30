import { Effect, Option, Queue, Stream, SubscriptionRef } from 'effect';
import type { ClientFailure } from '../client/failure';
import { keepLoaded, type PageLoad, pageOpens } from './page-load';
import type { ListView } from './workspace-list';

/** What is held of one part of a page. */
export interface PartState<A> extends PageLoad {
  /** What the last load that succeeded brought. */
  readonly value: Option.Option<A>;
}

interface PartSource<A, R> {
  /** Where the page is, as `placeKey` names it. */
  readonly place: string;
  /** The list the page was opened from, which says what place is shown and whether its server answers. */
  readonly list: Stream.Stream<ListView<unknown>>;
  readonly read: Effect.Effect<A, ClientFailure, R>;
  /** The live events after which the part may differ. */
  readonly events: Stream.Stream<unknown>;
  /** Whether what was read once is kept for as long as the page is open. */
  readonly readsOnce?: boolean;
}

/** One part of a page that holds a single value, kept current by `keepLoaded` for as long as its scope is open. */
export const openPart = <A, R>({ place, list, read, events, readsOnce }: PartSource<A, R>) =>
  Effect.gen(function* () {
    const state = yield* SubscriptionRef.make<PartState<A>>({ ...pageOpens, value: Option.none() });
    const taps = yield* Queue.unbounded<Effect.Effect<void>>();
    const askNow = yield* keepLoaded({
      place,
      list,
      held: state,
      isMissing: ({ value }) => Option.isNone(value),
      events,
      read: Effect.gen(function* () {
        const { value } = yield* SubscriptionRef.get(state);
        if (readsOnce === true && Option.isSome(value)) return {};
        return { value: Option.some(yield* read) };
      }),
    });
    yield* Effect.forkScoped(Effect.forever(Effect.flatten(Queue.take(taps))));

    return {
      state,
      /** Loads because the person asks. */
      askNow,
      /** What a control calls to run `effect`, one tap after another. */
      tapped: (effect: Effect.Effect<void>) => () => {
        Queue.offerUnsafe(taps, effect);
      },
    };
  });

/** A part that is read once for as long as the page is open, for what hardly ever changes. */
export const openOnce = <A, R>(source: Pick<PartSource<A, R>, 'place' | 'list' | 'read'>) =>
  Effect.map(openPart({ ...source, events: Stream.empty, readsOnce: true }), ({ state }) =>
    SubscriptionRef.changes(state),
  );
