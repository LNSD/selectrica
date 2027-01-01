import {
  Cause,
  Clock,
  Duration,
  Effect,
  FiberSet,
  Option,
  Ref,
  Semaphore,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type ImageFailure, timed } from '../client/activity';
import type { ImageClient, ImageFailed, ImageLoad } from '../client/image';
import {
  type AccountOwner,
  Environments,
  type Images,
  type WorkspaceOwner,
} from './environment/environments';
import type { HeldImage } from './environment/image-files';
import { type ImageKind, ImageSlots } from './image-slots';

/** What the images of a list are for. Those of a conversation are held in memory alone, by `ChatImages`. */
type ListedKind = Exclude<ImageKind, 'conversation'>;

/** The record's entry for the loads of one list, by what the images are for. */
const entryTag = {
  logo: 'LogosLoaded',
  'person-picture': 'PersonPictureLoaded',
  picture: 'PicturesLoaded',
} as const satisfies Record<ListedKind, string>;

/** Whose images these are: an account or one of its workspaces, in one life of its data. */
export type ImageOwner = (AccountOwner | WorkspaceOwner) & { readonly generation: number };

/** What a loaded list says of its items' images. */
export interface Listing<Id> {
  /** Each item the app could read, with the address of its image; empty when it has none. */
  readonly items: ReadonlyArray<{ readonly id: Id; readonly address: string }>;
  /** Whether every entry could be read. Only then is an item the list leaves out gone. */
  readonly complete: boolean;
  /** Whether the phone's images may be removed for it: not while the phone still holds an earlier list. */
  readonly removes: boolean;
}

/** The images of one kind of item, of the owner shown. */
export interface HeldImages<Id, Of extends ImageOwner> {
  /** The image file of each item the phone holds one for, now and after every change. */
  readonly view: Stream.Stream<ReadonlyMap<Id, string>>;
  /**
   * Shows the images held for another owner, or for none, and stops the loads of the previous one. With none, every
   * wait is forgotten too, as at a sign-out.
   */
  readonly show: (owner: Option.Option<Of>) => Effect.Effect<void>;
  /** Hides the images and stops their loads, before another owner's are shown. A stopped load has no wait. */
  readonly leave: Effect.Effect<void>;
  /**
   * Takes a loaded list: removes the images it says are gone and starts loading those that are due, which the caller
   * does not wait for.
   */
  readonly listed: (owner: Of, listing: Listing<Id>) => Effect.Effect<void>;
  /** Ends every wait after a failed load. A load running now that fails is tried once more at once. */
  readonly endWaits: Effect.Effect<void>;
}

/** What tells one kind of image from another. */
interface Rules<Id, Of> {
  readonly kind: ListedKind;
  readonly load: ImageLoad;
  readonly images: (environments: Environments['Service'], of: Of) => Images<Id>;
  /** How long an address that failed is not loaded again; without it, each list loads it again. */
  readonly wait: Option.Option<Duration.Duration>;
}

/** The images shown, and the address each item's image was last listed at. */
interface Shown<Id, Of> {
  readonly owner: Option.Option<Of>;
  readonly held: ReadonlyMap<Id, HeldImage>;
  readonly listed: ReadonlyMap<Id, string>;
}

const ownerKey = (owner: ImageOwner) =>
  JSON.stringify([
    owner.environment,
    owner.account,
    'workspace' in owner ? owner.workspace : null,
    owner.generation,
  ]);

const isOf = <Id, Of extends ImageOwner>(shown: Shown<Id, Of>, of: Of) =>
  Option.exists(shown.owner, (owner) => ownerKey(owner) === ownerKey(of));

/** How one load ended. One overtaken by a newer list, or by the end of its owner, neither loaded nor failed. */
type LoadEnd = 'loaded' | 'overtaken' | ImageFailure;

const hasFailed = (end: LoadEnd): end is ImageFailure => end !== 'loaded' && end !== 'overtaken';

/** How many loads ended for each reason but success. */
const failures = (ends: ReadonlyArray<LoadEnd>) => {
  const counts: Partial<Record<ImageFailure, number>> = {};
  for (const end of ends) if (hasFailed(end)) counts[end] = (counts[end] ?? 0) + 1;
  return counts;
};

/** An image to load, and the address it is listed at. */
interface Due<Id> {
  readonly id: Id;
  readonly address: string;
  readonly load: Effect.Effect<Uint8Array, ImageFailed, ImageClient>;
}

/** What a loaded list changes. */
interface Decision<Id, Of> {
  readonly shown: Shown<Id, Of>;
  /** Whether a listed item has no image any more. */
  readonly hasNone: (id: Id) => boolean;
  /** Whether an item is gone; never after an incomplete list, which cannot say so. */
  readonly isGone: (id: Id) => boolean;
  /** Each address that can be used and is not held. */
  readonly due: ReadonlyArray<Due<Id>>;
}

/**
 * What a list loaded from the server at `serverUrl` changes (adr-019 decisions 4, 5 and 9). A listed item keeps the
 * image it has while its address can be used, a changed one included until the new image is there. An item that an
 * incomplete list leaves out stays as it was.
 */
const decide = <Id, Of>(
  shown: Shown<Id, Of>,
  { items, complete }: Listing<Id>,
  loadOf: ImageLoad,
  serverUrl: string,
): Decision<Id, Of> => {
  const usable = items.flatMap(
    ({ id, address }): ReadonlyArray<Due<Id>> =>
      Option.toArray(Option.map(loadOf(serverUrl, address), (load) => ({ id, address, load }))),
  );
  const present = new Set(items.map(({ id }) => id));
  const addresses = new Map(usable.map(({ id, address }) => [id, address]));
  const hasNone = (id: Id) => present.has(id) && !addresses.has(id);
  const isGone = (id: Id) => complete && !present.has(id);
  const remaining = <V>(map: ReadonlyMap<Id, V>) =>
    new Map([...map].filter(([id]) => !hasNone(id) && !isGone(id)));
  const held = remaining(shown.held);
  return {
    shown: {
      ...shown,
      listed: new Map([...remaining(shown.listed), ...addresses]),
      held: held.size === shown.held.size ? shown.held : held,
    },
    hasNone,
    isGone,
    due: usable.filter(({ id, address }) => held.get(id)?.address !== address),
  };
};

/**
 * Keeps one image for each item of a list the app loads, on the phone and in the files a screen draws. Logos and the
 * person's own picture (adr-019) and the pictures of agents and squads (adr-020) differ only by their `Rules`.
 */
export const makeHeldImages = <Id extends string, Of extends ImageOwner>(rules: Rules<Id, Of>) =>
  Effect.gen(function* () {
    const environments = yield* Environments;
    const slots = yield* ImageSlots;
    const client = yield* Effect.context<ImageClient>();
    const nothing: Shown<Id, Of> = { owner: Option.none(), held: new Map(), listed: new Map() };
    const shown = yield* SubscriptionRef.make(nothing);
    // One change at a time, so a load is saved only while its address is still the listed one (adr-019 decision 8).
    const changing = yield* Semaphore.make(1);
    const loads = yield* FiberSet.make<void>();
    // The address each running load was started for, so a refresh meanwhile does not load it twice.
    const running = yield* Ref.make<ReadonlyMap<Id, string>>(new Map());
    // Until when each address that failed waits, and how often the waits were ended early.
    const waits = yield* Ref.make<ReadonlyMap<string, number>>(new Map());
    const endings = yield* Ref.make(0);

    const imagesOf = (of: Of) => rules.images(environments, of);

    /** A wait's own name: the same address of another item, workspace, account or server waits for itself. */
    const waitKey = (of: Of, id: Id, address: string) =>
      JSON.stringify([ownerKey(of), id, address]);

    const startWait = (of: Of, id: Id, address: string) =>
      Option.match(rules.wait, {
        onNone: () => Effect.void,
        onSome: (wait) =>
          Effect.flatMap(Clock.currentTimeMillis, (now) =>
            Ref.update(waits, (all) =>
              new Map(all).set(waitKey(of, id, address), now + Duration.toMillis(wait)),
            ),
          ),
      });

    /**
     * Removes the images of the listed items that have none any more and of the items that are gone. The phone's files
     * say which those are, so a removal that failed, was cut short or was missed by an incomplete list is made good by
     * the next one.
     */
    const removeGone = (images: Images<Id>, { hasNone, isGone }: Decision<Id, Of>) =>
      Effect.gen(function* () {
        for (const id of yield* images.ids) {
          if (isGone(id)) yield* images.remove(id);
          else if (hasNone(id)) yield* images.removeImage(id);
        }
      }).pipe(
        Effect.catch((failure) => Effect.logWarning('images not removed', Cause.fail(failure))),
      );

    const isStillListed = (of: Of, id: Id, address: string) =>
      Effect.map(
        SubscriptionRef.get(shown),
        (now) => isOf(now, of) && now.listed.get(id) === address,
      );

    /** Saves and shows a loaded image, unless the list or the owner has moved on. */
    const keep = (of: Of, id: Id, address: string, image: Uint8Array) =>
      changing.withPermits(1)(
        Effect.gen(function* () {
          if (!(yield* isStillListed(of, id, address))) return 'overtaken' as const;
          const saved = yield* Effect.result(imagesOf(of).set(id, address, image));
          if (saved._tag === 'Failure') return 'not saved' as const;
          if (Option.isNone(saved.success)) return 'overtaken' as const;
          const added = saved.success.value;
          yield* SubscriptionRef.update(shown, (now) => ({
            ...now,
            held: new Map(now.held).set(id, added),
          }));
          return 'loaded' as const;
        }).pipe(Effect.uninterruptible),
      );

    const tryOnce = (of: Of, { id, address, load }: Due<Id>): Effect.Effect<LoadEnd> =>
      Effect.gen(function* () {
        // It may have waited for a place while a newer list moved on.
        if (!(yield* isStillListed(of, id, address))) return 'overtaken';
        const image = yield* Effect.result(Effect.provide(load, client));
        return image._tag === 'Failure'
          ? image.failure.problem
          : yield* keep(of, id, address, image.success);
      });

    const loadOne = (of: Of, due: Due<Id>) => {
      const { id, address } = due;
      return Effect.gen(function* () {
        while (true) {
          const endedBefore = yield* Ref.get(endings);
          const end = yield* tryOnce(of, due);
          if (Option.isNone(rules.wait) || !hasFailed(end)) return end;
          if (endedBefore === (yield* Ref.get(endings))) {
            yield* startWait(of, id, address);
            return end;
          }
          // The waits were ended while it ran, and the list that followed may already have loaded without it.
        }
      }).pipe(
        slots.within(rules.kind),
        Effect.ensuring(
          Ref.update(running, (all) =>
            all.get(id) === address ? new Map([...all].filter(([other]) => other !== id)) : all,
          ),
        ),
      );
    };

    /** The due images that are neither loading nor waiting after a failure. */
    const toLoad = (of: Of, due: ReadonlyArray<Due<Id>>) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const waiting = yield* Ref.updateAndGet(
          waits,
          (all) => new Map([...all].filter(([, until]) => until > now)),
        );
        const loading = yield* Ref.get(running);
        return due.filter(
          ({ id, address }) =>
            loading.get(id) !== address && !waiting.has(waitKey(of, id, address)),
        );
      });

    const leave = Effect.gen(function* () {
      // Hidden first: a queued load that is handed the place of a stopped one then finds nothing listed and sends nothing.
      yield* changing.withPermits(1)(SubscriptionRef.set(shown, nothing));
      yield* FiberSet.clear(loads);
      yield* Ref.set(running, new Map());
    });

    const images: HeldImages<Id, Of> = {
      view: SubscriptionRef.changes(shown).pipe(
        Stream.map(({ held }) => held),
        Stream.changesWith((a, b) => a === b),
        Stream.map((held) => new Map([...held].map(([id, { uri }]) => [id, uri]))),
      ),
      leave,
      show: (owner) =>
        Effect.gen(function* () {
          yield* leave;
          if (Option.isNone(owner)) return yield* Ref.set(waits, new Map());
          yield* changing.withPermits(1)(
            Effect.gen(function* () {
              const held = yield* imagesOf(owner.value).held.pipe(
                Effect.orElseSucceed(() => nothing.held),
              );
              yield* SubscriptionRef.set(shown, { owner, held, listed: new Map() });
            }),
          );
        }),
      endWaits: Effect.andThen(
        Ref.set(waits, new Map()),
        Ref.update(endings, (n) => n + 1),
      ),
      listed: (of, listing) =>
        changing.withPermits(1)(
          Effect.gen(function* () {
            const now = yield* SubscriptionRef.get(shown);
            const session = yield* environments.activeSession;
            if (!isOf(now, of) || Option.isNone(session)) return;
            if (session.value.environment !== of.environment) return;
            const { url, activity } = session.value.server;

            const decision = decide(now, listing, rules.load, url);
            yield* SubscriptionRef.set(shown, decision.shown);
            if (listing.removes) yield* removeGone(imagesOf(of), decision);
            // Read after the removals, during which a load may have ended.
            const due = yield* toLoad(of, decision.due);
            if (due.length === 0) return;
            yield* Ref.update(
              running,
              (all) => new Map([...all, ...due.map(({ id, address }) => [id, address] as const)]),
            );
            yield* FiberSet.run(
              loads,
              Effect.forEach(due, (image) => loadOne(of, image), { concurrency: 'unbounded' }).pipe(
                timed((exit, times) =>
                  exit._tag === 'Failure'
                    ? Effect.void
                    : activity.add({
                        _tag: entryTag[rules.kind],
                        ...times,
                        loaded: exit.value.filter((end) => end === 'loaded').length,
                        failed: failures(exit.value),
                      }),
                ),
                Effect.tap((ends) =>
                  Effect.annotateCurrentSpan({
                    [`${rules.kind}s.loaded`]: ends.filter((end) => end === 'loaded').length,
                    [`${rules.kind}s.failed`]: JSON.stringify(failures(ends)),
                  }),
                ),
                Effect.withSpan(`${rules.kind}s.load`),
                Effect.asVoid,
              ),
            );
          }).pipe(Effect.uninterruptible),
        ),
    };
    return images;
  });
