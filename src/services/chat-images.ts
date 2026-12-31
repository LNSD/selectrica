import { Context, Effect, Layer, Ref, Stream, SubscriptionRef } from 'effect';
import * as Base64 from 'effect/encoding/Base64';
import type { Credential, RefusedCredential } from '../client/credential';
import type { FileId } from '../client/files';
import { type FileCopy, fileImageLoad, type ImageClient, type ImageProblem } from '../client/image';
import { parameters } from '../client/parameters';
import { accountKey } from './chat-transcripts';
import type { AccountOwner } from './environment/environments';
import { ImageSlots } from './image-slots';
import { LiveEvents } from './live-events';
import { WorkspaceChoice } from './workspace';

/** One copy of an image of a conversation. */
export interface ImageCopy {
  readonly id: FileId;
  readonly copy: FileCopy;
}

interface LoadedImage {
  /** Holds the image itself, so that nothing of it is written to the phone. */
  readonly uri: string;
  /** Whether it is the image as it was sent, and no smaller copy. */
  readonly isWhole: boolean;
}

/** How far an image is. */
export type ImageNow =
  | { readonly is: 'loading' }
  | ({ readonly is: 'loaded' } & LoadedImage)
  | { readonly is: 'failed'; readonly problem: ImageProblem };

/** What another try does not change: the server has no such image, or none the app may load or can draw. */
const lasting: ReadonlySet<ImageProblem> = new Set([
  'not available',
  'redirect refused',
  'too many redirects',
  'too large',
  'not an image',
]);

export const canLoadAgain = (problem: ImageProblem) => !lasting.has(problem);

/** Bytes turned into text in one go; a multiple of three, so that the parts join. Whole, a photo would hold a tap up. */
const encodedAtOnce = 96 * 1024;

const dataUriOf = (bytes: Uint8Array) =>
  Effect.gen(function* () {
    // Android tells the kind of an image from the image.
    const parts = ['data:image/*;base64,'];
    for (let at = 0; at < bytes.length; at += encodedAtOnce) {
      parts.push(Base64.encode(bytes.subarray(at, at + encodedAtOnce)));
      yield* Effect.yieldNow;
    }
    return parts.join('');
  });

/** The images loaded, by file and copy, the last used at the end. */
type Images = ReadonlyMap<string, LoadedImage>;

const withImage = (images: Images, key: string, image: LoadedImage): Images => {
  const all = [...images].filter(([its]) => its !== key);
  all.push([key, image]);
  let size = all.reduce((sum, [, its]) => sum + its.uri.length, 0);
  while (size > parameters.chatImage.held) size -= all.shift()?.[1].uri.length ?? size;
  return new Map(all);
};

export class ChatImages extends Context.Service<
  ChatImages,
  {
    /**
     * One image of the account's conversations: it loads for as long as this is read. One that failed loads again after
     * `loadAgain`, and by itself once live updates run again, as they do when the connection is back.
     */
    readonly image: (owner: AccountOwner, of: ImageCopy) => Stream.Stream<ImageNow>;
    /** Every image that failed loads again, as what kept one from loading mostly kept the others too. */
    readonly loadAgain: Effect.Effect<void>;
  }
>()('chats/ChatImages') {}

/**
 * The images of conversations. Like the messages, they are never stored: they go with the app, and when another account or
 * none is shown. The `original` copy of a large image is not held at all once its page is left, unless it stands in for a smaller one.
 */
export const layer = Layer.effect(
  ChatImages,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const slots = yield* ImageSlots;
    const live = yield* LiveEvents;
    const client = yield* Effect.context<ImageClient | Credential | RefusedCredential>();
    const held = yield* Ref.make<{ readonly account: string | undefined; readonly images: Images }>(
      { account: undefined, images: new Map() },
    );
    const rounds = yield* SubscriptionRef.make(0);
    const loadAgain = SubscriptionRef.update(rounds, (n) => n + 1);

    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) => {
        const account = view.status === 'ready' ? accountKey(view.owner) : undefined;
        return Ref.update(held, (now) =>
          now.account === account ? now : { account, images: new Map() },
        );
      }),
    );
    yield* Effect.forkScoped(Stream.runForEach(live.accepted, () => loadAgain));

    const loadCopy = ({ id, copy }: ImageCopy) =>
      fileImageLoad(id, copy).pipe(
        Effect.flatMap(dataUriOf),
        Effect.map((uri): LoadedImage => ({ uri, isWhole: copy !== 'thumbnail' })),
        slots.within('conversation'),
        Effect.provide(client),
        // Which image it is stays out of the record.
        Effect.tapError(({ problem }) => Effect.annotateCurrentSpan({ 'image.problem': problem })),
        Effect.withSpan('chat-image.load', { attributes: { 'image.copy': copy } }),
      );

    /**
     * The server names a smaller copy of every large image, also of one it cannot make a copy of, and then answers for the
     * copy as for a file that is gone (upstream `server/internal/handler/attachment_thumbnail.go`, read at `88c2c27d`). Only
     * the image as it was sent tells the two apart.
     */
    const load = (of: ImageCopy) =>
      loadCopy(of).pipe(
        Effect.catchIf(
          ({ problem }) => of.copy === 'thumbnail' && problem === 'not available',
          () => loadCopy({ ...of, copy: 'original' }),
        ),
      );

    /** Loads an image into `state`, again after each `loadAgain` while that can help, and gives it to `hold`. */
    const loadInto = (
      state: SubscriptionRef.SubscriptionRef<ImageNow>,
      of: ImageCopy,
      hold: (image: LoadedImage) => Effect.Effect<void>,
    ) =>
      Effect.gen(function* () {
        while (true) {
          const round = yield* SubscriptionRef.get(rounds);
          const end = yield* Effect.result(load(of));
          if (end._tag === 'Success') {
            if (of.copy !== 'original') yield* hold(end.success);
            return yield* SubscriptionRef.set(state, { is: 'loaded', ...end.success });
          }
          const { problem } = end.failure;
          yield* SubscriptionRef.set(state, { is: 'failed', problem });
          if (!canLoadAgain(problem)) return;
          yield* Stream.runHead(
            Stream.filter(SubscriptionRef.changes(rounds), (now) => now !== round),
          );
          yield* SubscriptionRef.set(state, { is: 'loading' });
        }
      });

    return ChatImages.of({
      loadAgain,
      image: (owner, of) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const key = `${of.id}/${of.copy}`;
            const isOwn = ({ account }: { readonly account: string | undefined }) =>
              account === accountKey(owner);
            const before = yield* Ref.modify(held, (now) => {
              const image = isOwn(now) ? now.images.get(key) : undefined;
              return image === undefined
                ? [undefined, now]
                : [image, { ...now, images: withImage(now.images, key, image) }];
            });
            if (before !== undefined) return Stream.make<[ImageNow]>({ is: 'loaded', ...before });
            const state = yield* SubscriptionRef.make<ImageNow>({ is: 'loading' });
            yield* Effect.forkScoped(
              loadInto(state, of, (image) =>
                Ref.update(held, (now) =>
                  isOwn(now) ? { ...now, images: withImage(now.images, key, image) } : now,
                ),
              ),
            );
            return SubscriptionRef.changes(state);
          }),
        ),
    });
  }),
);
