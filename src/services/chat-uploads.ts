import {
  Clock,
  Context,
  DateTime,
  Effect,
  Exit,
  FiberMap,
  Layer,
  Option,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type ChatId, uploadChatImage } from '../client/chats';
import { type Failure, failureOf } from '../client/failure';
import { parameters } from '../client/parameters';
import { heldAt } from '../client/retry';
import type { ClientServices } from '../client/services';
import { type ActionAt, ActionNotices, accountOf, actionKey, type Past } from './action-notices';
import { accountKey, isDrawn } from './chat-transcripts';
import { type PickedImage, type UploadedImage, uploadedAs } from './draft-image';
import { PhonePhotos } from './environment/phone-photos';
import { WorkspaceChoice } from './workspace';

/** How the image of a message being written stands. Only the server having it lets the message go out. */
export type ImageUpload =
  | { readonly is: 'idle' }
  | { readonly is: 'uploading' }
  /** The person stopped it, or what they had written changed under it. Nothing was sent. */
  | { readonly is: 'cancelled' }
  /** It did not reach the server, or may not have. Either way no message was sent. */
  | { readonly is: 'failed'; readonly failure: Failure }
  /** The phone no longer has the copy. */
  | { readonly is: 'unreadable' }
  /** The image picked is not in the field. */
  | { readonly is: 'not-added'; readonly why: 'too-large' | 'wrong-kind' | 'unreadable' }
  /** A message that came back had an image too, and the field holds one. */
  | { readonly is: 'left-out' };

/** The field an image is in, and the action that sends what it holds, whose notice tells of an upload that failed. */
export interface UploadAt {
  readonly at: ActionAt;
  readonly name: string;
  readonly past: Past;
}

export class ChatUploads extends Context.Service<
  ChatUploads,
  {
    /** Once for each change of any. */
    readonly changes: Stream.Stream<unknown>;
    readonly now: (of: UploadAt) => Effect.Effect<ImageUpload>;
    /**
     * Opens the phone's picker and gives the image to `add`, which says whether the field took it. An image that the server
     * or the app would not take is refused here. It does nothing while a picker is open, and goes on when the caller leaves.
     */
    readonly pick: (
      of: UploadAt,
      add: (image: PickedImage) => Effect.Effect<boolean>,
    ) => Effect.Effect<void>;
    /**
     * Uploads the image of a field, once, for a message of `chat`; `send` then sends that message, and says whether it
     * was as it stood when the upload began. It does nothing while one is uploaded for that field, or before the time a
     * refusal stated, and goes on when the caller leaves. Nothing is uploaded again but by the person.
     */
    readonly upload: (
      of: UploadAt,
      chat: ChatId | undefined,
      image: PickedImage,
      send: (uploaded: UploadedImage) => Effect.Effect<boolean>,
    ) => Effect.Effect<void>;
    /** Stops an upload. Once the image has arrived and its message goes out, it does nothing. */
    readonly cancel: (of: UploadAt) => Effect.Effect<void>;
    readonly leftOut: (of: UploadAt) => Effect.Effect<void>;
    /** Forgets what was said of an image that is not in the field. */
    readonly dropNotice: (of: UploadAt) => Effect.Effect<void>;
    /** Ends all there is of a field whose image went, with its copy on the phone. */
    readonly forget: (of: UploadAt, image: PickedImage | undefined) => Effect.Effect<void>;
  }
>()('chats/ChatUploads') {}

type Phase =
  | Exclude<ImageUpload, { is: 'uploading' }>
  /** `hasArrived` once the image arrived: its message is about to go out, and nothing can stop that. */
  | { readonly is: 'uploading'; readonly run: object; readonly hasArrived: boolean };
interface Held {
  /** Whose images these are; none while no account is shown. */
  readonly account: string | undefined;
  readonly phases: ReadonlyMap<string, Phase>;
}

const idle: Phase = { is: 'idle' };

/** Uploads the images of messages, in memory alone. They end, and the copies go, as another account or none is shown. */
export const layer = Layer.effect(
  ChatUploads,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const notices = yield* ActionNotices;
    const photos = yield* PhonePhotos;
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;
    const state = yield* SubscriptionRef.make<Held>({ account: undefined, phases: new Map() });
    // By run and not by field, so that a late stop of one never ends the next of the same field.
    const running = yield* FiberMap.make<object, void, never>();
    let isPicking = false;

    /** Ends the upload of a phase that was replaced, without waiting for its end. */
    const stop = (phase: Phase) =>
      phase.is === 'uploading'
        ? Effect.asVoid(Effect.forkIn(FiberMap.remove(running, phase.run), scope))
        : Effect.void;
    // What an earlier run of the app left is of no use: no field knows of it.
    yield* photos.clear;
    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) =>
        Effect.gen(function* () {
          const account = accountOf(view);
          const ended = yield* SubscriptionRef.modify(
            state,
            (now): [ReadonlyArray<Phase> | undefined, Held] =>
              now.account === account
                ? [undefined, now]
                : [[...now.phases.values()], { account, phases: new Map() }],
          );
          if (ended === undefined) return;
          yield* Effect.forEach(ended, stop, { discard: true });
          // Also with no phase: an image only picked has none.
          yield* photos.clear;
        }),
      ),
    );

    const keyOf = ({ at, name }: UploadAt) => actionKey(name, at);
    /** Changes how one stands while its account is shown, and gives how it stood if that changed. */
    const change = (of: UploadAt, by: (now: Phase) => Phase) =>
      SubscriptionRef.modify(state, (held): [Option.Option<Phase>, Held] => {
        const before = held.phases.get(keyOf(of)) ?? idle;
        const after = held.account === accountKey(of.at.place.owner) ? by(before) : before;
        return after === before
          ? [Option.none(), held]
          : [Option.some(before), { ...held, phases: new Map(held.phases).set(keyOf(of), after) }];
      });
    const isOf = (phase: Phase, run: object) => phase.is === 'uploading' && phase.run === run;
    /** Ends `run`, unless it ended before. */
    const end = (of: UploadAt, run: object, phase: Phase) =>
      Effect.map(
        change(of, (now) => (isOf(now, run) ? phase : now)),
        Option.isSome,
      );

    const attempt = (
      of: UploadAt,
      run: object,
      chat: ChatId | undefined,
      image: PickedImage,
      send: (uploaded: UploadedImage) => Effect.Effect<boolean>,
    ) =>
      Effect.gen(function* () {
        const bytes = yield* Effect.option(photos.read(image.uri));
        if (Option.isNone(bytes)) return yield* end(of, run, { is: 'unreadable' });
        const { name, type } = image;
        const sent = yield* Effect.exit(
          uploadChatImage(of.at.place.workspace, chat, { name, type, bytes: bytes.value }),
        );
        if (Exit.isFailure(sent)) {
          const failure = failureOf(sent.cause);
          if (yield* end(of, run, { is: 'failed', failure }))
            yield* notices.post(of.at.place, {
              ended: { is: 'refused', failure },
              key: keyOf(of),
              name: of.name,
              target: of.at.target,
              past: of.past,
            });
          return;
        }
        yield* Effect.gen(function* () {
          // In one step with `cancel`, so that one of the two alone wins.
          const isFirst = yield* change(of, (now) =>
            isOf(now, run) ? { is: 'uploading', run, hasArrived: true } : now,
          );
          if (Option.isNone(isFirst)) return;
          const isSent = yield* send(uploadedAs(image, sent.value));
          yield* end(of, run, isSent ? idle : { is: 'cancelled' });
          if (isSent) yield* photos.remove(image.uri);
        }).pipe(Effect.uninterruptible);
      }).pipe(Effect.provide(client));

    return ChatUploads.of({
      changes: SubscriptionRef.changes(state),
      now: (of) =>
        Effect.map(SubscriptionRef.get(state), ({ phases }): ImageUpload => {
          const phase = phases.get(keyOf(of)) ?? idle;
          return phase.is === 'uploading' ? { is: 'uploading' } : phase;
        }),
      pick: (of, add) =>
        Effect.suspend(() => {
          if (isPicking) return Effect.void;
          isPicking = true;
          const refuse = (why: Extract<ImageUpload, { is: 'not-added' }>['why']) =>
            change(of, (now) => (now.is === 'uploading' ? now : { is: 'not-added', why }));
          const picking = Effect.gen(function* () {
            const picked = yield* photos.pick;
            if (Option.isNone(picked)) return;
            const { uri, name, type, bytes } = picked.value;
            const why = !isDrawn(type)
              ? 'wrong-kind'
              : bytes > parameters.chatUpload.bytes
                ? 'too-large'
                : undefined;
            if (why !== undefined) yield* refuse(why);
            if (why !== undefined || !(yield* add({ uri, name, type }))) yield* photos.remove(uri);
          }).pipe(
            Effect.catch(() => refuse('unreadable')),
            Effect.ensuring(
              Effect.sync(() => {
                isPicking = false;
              }),
            ),
          );
          return Effect.asVoid(Effect.forkIn(Effect.interruptible(picking), scope));
        }).pipe(Effect.uninterruptible),
      upload: (of, chat, image, send) =>
        Effect.gen(function* () {
          const run = {};
          const time = DateTime.makeUnsafe(yield* Clock.currentTimeMillis);
          // In one step, so that a second tap finds the first one's upload under way.
          const started = yield* change(of, (now) =>
            now.is === 'uploading' ||
            (now.is === 'failed' && Option.isSome(heldAt(now.failure, time)))
              ? now
              : { is: 'uploading', run, hasArrived: false },
          );
          if (Option.isNone(started)) return;
          yield* FiberMap.run(
            running,
            run,
            Effect.interruptible(Effect.asVoid(attempt(of, run, chat, image, send))),
          );
        }).pipe(Effect.uninterruptible),
      cancel: (of) =>
        Effect.gen(function* () {
          const before = yield* change(of, (now) =>
            now.is === 'uploading' && !now.hasArrived ? { is: 'cancelled' } : now,
          );
          if (Option.isSome(before)) yield* stop(before.value);
        }).pipe(Effect.uninterruptible),
      leftOut: (of) =>
        Effect.asVoid(change(of, (now) => (now.is === 'uploading' ? now : { is: 'left-out' }))),
      dropNotice: (of) =>
        Effect.asVoid(
          change(of, (now) => (now.is === 'not-added' || now.is === 'left-out' ? idle : now)),
        ),
      forget: (of, image) =>
        Effect.gen(function* () {
          const before = yield* change(of, () => idle);
          if (Option.isSome(before)) yield* stop(before.value);
          if (image !== undefined) yield* photos.remove(image.uri);
        }).pipe(Effect.uninterruptible),
    });
  }),
);
