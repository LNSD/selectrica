import { Context, Data, type Effect, type Option } from 'effect';

/** An image the person picked, as a copy of their own that the app can read until `remove` or `clear`. */
export interface PickedPhoto {
  readonly uri: string;
  readonly name: string;
  /** Its media type, as the phone says. */
  readonly type: string;
  readonly bytes: number;
}

/** The phone gave no image, or can no longer read the copy. It holds no cause: a native message may name the file. */
export class PhotoUnreadable extends Data.TaggedError('PhotoUnreadable') {}

/** The phone's own way to pick an image, which shows the app that image alone and so needs no permission. */
export class PhonePhotos extends Context.Service<
  PhonePhotos,
  {
    /** Opens the picker. None when the person left it without an image. */
    readonly pick: Effect.Effect<Option.Option<PickedPhoto>, PhotoUnreadable>;
    readonly read: (uri: string) => Effect.Effect<Uint8Array, PhotoUnreadable>;
    readonly remove: (uri: string) => Effect.Effect<void>;
    /** Removes every copy, also those an earlier run of the app left. */
    readonly clear: Effect.Effect<void>;
  }
>()('environment/PhonePhotos') {}
