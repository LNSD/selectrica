import { Context, Deferred, Effect, Layer } from 'effect';
import { parameters } from '../client/parameters';

/**
 * What an image is for, in the order those that wait go: what a person reads first, and pictures of agents and squads last
 * (adr-020 decision 7).
 */
const kinds = ['conversation', 'logo', 'person-picture', 'picture'] as const;
export type ImageKind = (typeof kinds)[number];

/**
 * The places all images share to load in: `imagesAtOnce` at a time over every kind, so more agents or squads never take
 * the connection from the lists (adr-020 decision 8).
 */
export class ImageSlots extends Context.Service<
  ImageSlots,
  {
    /** Runs a load once a place is free for its kind, in the order the loads of that kind asked. */
    readonly within: (
      kind: ImageKind,
    ) => <A, E, R>(load: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  }
>()('images/ImageSlots') {}

export const layer = Layer.sync(ImageSlots, () => {
  // Changed only in single synchronous steps. While a place is free nobody waits.
  let free: number = parameters.imagesAtOnce;
  const waiting: Record<ImageKind, Array<Deferred.Deferred<void>>> = {
    conversation: [],
    logo: [],
    'person-picture': [],
    picture: [],
  };

  const release = Effect.suspend(() => {
    const next = kinds
      .map((kind) => waiting[kind])
      .find((turns) => turns.length > 0)
      ?.shift();
    if (next !== undefined) return Effect.asVoid(Deferred.succeed(next, undefined));
    free += 1;
    return Effect.void;
  });

  /** Gives up a wait; one that was granted a place meanwhile passes it on. */
  const leave = (kind: ImageKind, turn: Deferred.Deferred<void>) =>
    Effect.suspend(() => {
      const at = waiting[kind].indexOf(turn);
      if (at === -1) return release;
      waiting[kind].splice(at, 1);
      return Effect.void;
    });

  return ImageSlots.of({
    within: (kind) => (load) =>
      Effect.uninterruptibleMask((restore) => {
        const turn = Effect.suspend(() => {
          if (free > 0) {
            free -= 1;
            return Effect.void;
          }
          const mine = Deferred.makeUnsafe<void>();
          waiting[kind].push(mine);
          return Effect.onInterrupt(restore(Deferred.await(mine)), () => leave(kind, mine));
        });
        return Effect.andThen(turn, Effect.ensuring(restore(load), release));
      }),
  });
});
