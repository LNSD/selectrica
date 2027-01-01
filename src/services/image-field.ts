import { Effect, type Stream } from 'effect';
import type { ChatId } from '../client/chats';
import type { Action, ActionView } from './action';
import type { ActionAt } from './action-notices';
import type { ChatUploads, ImageUpload, UploadAt } from './chat-uploads';
import { type DraftImage, isUploaded, type PickedImage } from './draft-image';

/** What an action sends may hold an image. */
interface WithImage {
  readonly image?: DraftImage;
}

/** The image of a field whose content an action sends. */
export interface ImageField<Input> {
  readonly changes: Stream.Stream<unknown>;
  readonly now: (at: ActionAt) => Effect.Effect<ImageUpload>;
  /** `edit` of the action, which changes nothing while the image is uploaded: what goes out is what the person sent. */
  readonly edit: Action<Input>['edit'];
  /** Opens the phone's picker. It does nothing with an image there, or while the action runs. */
  readonly pick: (at: ActionAt) => Effect.Effect<void>;
  readonly remove: (at: ActionAt) => Effect.Effect<void>;
  readonly cancel: (at: ActionAt) => Effect.Effect<void>;
  /** Says that the image of what came back into the field had no room in it. */
  readonly leftOut: (at: ActionAt) => Effect.Effect<void>;
  /** Ends its upload and removes its copy, for a field that is emptied. */
  readonly forget: (at: ActionAt) => Effect.Effect<void>;
  /** Runs `go`, once the server has the image if there is one that it has not. */
  readonly send: (
    at: ActionAt,
    chat: ChatId | undefined,
    go: (at: ActionAt) => Effect.Effect<void>,
  ) => Effect.Effect<void>;
}

const pickedIn = ({ image }: WithImage): PickedImage | undefined =>
  image === undefined || isUploaded(image) ? undefined : image;

export const imageFieldOf = <Input extends WithImage>(
  uploads: ChatUploads['Service'],
  action: Pick<Action<Input>, 'name' | 'past' | 'isReady' | 'isSame' | 'now' | 'edit'>,
  withoutImage: (input: Input) => Input,
): ImageField<Input> => {
  const of = (at: ActionAt): UploadAt => ({
    at,
    name: action.name,
    past: action.past,
  });
  const isUploading = (at: ActionAt) =>
    Effect.map(uploads.now(of(at)), ({ is }) => is === 'uploading');
  const edit: ImageField<Input>['edit'] = (at, by) =>
    Effect.gen(function* () {
      if (yield* isUploading(at)) return false;
      yield* uploads.dropNotice(of(at));
      return yield* action.edit(at, by);
    });
  const takesImage = ({ input, standing, isAvailable }: ActionView<Input>) =>
    isAvailable && input.image === undefined && standing.is !== 'running';
  const forget = (at: ActionAt) =>
    Effect.flatMap(action.now(at), ({ input }) => uploads.forget(of(at), pickedIn(input)));

  return {
    changes: uploads.changes,
    now: (at) => uploads.now(of(at)),
    edit,
    pick: (at) =>
      Effect.gen(function* () {
        if (!takesImage(yield* action.now(at))) return;
        yield* uploads.pick(of(at), (image) =>
          edit(at, (now) => (takesImage(now) ? { ...now.input, image } : now.input)),
        );
      }),
    remove: (at) =>
      Effect.gen(function* () {
        const { input, standing, isAvailable } = yield* action.now(at);
        if (!isAvailable || input.image === undefined || standing.is === 'running') return;
        if (yield* isUploading(at)) return;
        yield* forget(at);
        yield* action.edit(at, (now) => withoutImage(now.input));
      }),
    cancel: (at) => uploads.cancel(of(at)),
    leftOut: (at) => uploads.leftOut(of(at)),
    forget,
    send: (at, chat, go) =>
      Effect.gen(function* () {
        yield* uploads.dropNotice(of(at));
        const { input, standing, isAvailable } = yield* action.now(at);
        const picked = pickedIn(input);
        if (picked === undefined) return yield* go(at);
        if (!isAvailable || standing.is === 'running' || !action.isReady(input)) return;
        yield* uploads.upload(of(at), chat, picked, (image) =>
          Effect.gen(function* () {
            const isAsSent = yield* action.edit(at, (now) =>
              now.isAvailable && action.isSame(now.input, input)
                ? { ...now.input, image }
                : now.input,
            );
            if (isAsSent) yield* go(at);
            return isAsSent;
          }),
        );
      }),
  };
};
