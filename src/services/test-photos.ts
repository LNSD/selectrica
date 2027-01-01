import { Effect, Layer, Option } from 'effect';
import * as ChatUploads from './chat-uploads';
import { PhonePhotos, PhotoUnreadable, type PickedPhoto } from './environment/phone-photos';

export const photo: PickedPhoto = {
  uri: 'file:///picked/1.png',
  name: 'plan.png',
  type: 'image/png',
  bytes: 3,
};

/** A phone whose picker gives `picks` in turn, then nothing. `copies` holds the URIs of those the app has not removed. */
export const phoneWith = (...picks: ReadonlyArray<PickedPhoto>) => {
  const left = [...picks];
  const copies = new Set<string>();
  const layer = Layer.succeed(PhonePhotos, {
    pick: Effect.sync(() => {
      const picked = left.shift();
      if (picked !== undefined) copies.add(picked.uri);
      return Option.fromUndefinedOr(picked);
    }),
    read: (uri) =>
      Effect.suspend(() =>
        copies.has(uri)
          ? Effect.succeed(new Uint8Array([1, 2, 3]))
          : Effect.fail(new PhotoUnreadable()),
      ),
    remove: (uri) => Effect.sync(() => void copies.delete(uri)),
    clear: Effect.sync(() => copies.clear()),
  });
  return { copies, layer };
};

/** The uploads of images, over such a phone. */
export const uploadsOver = (phone: ReturnType<typeof phoneWith>) =>
  ChatUploads.layer.pipe(Layer.provide(phone.layer));
