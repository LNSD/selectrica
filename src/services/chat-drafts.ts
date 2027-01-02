import {
  Clock,
  Context,
  Effect,
  Equal,
  Exit,
  Layer,
  Option,
  Schema,
  SchemaTransformation,
  Stream,
  SubscriptionRef,
} from 'effect';
import {
  ChatId,
  type DraftRestore,
  dropDraftRestore,
  type QueuedTurn,
  readChatMessages,
  readDraftRestores,
  type StoppedReply,
  sendChatMessage,
  stopChatWork,
  takeOutQueued,
} from '../client/chats';
import { type Failure, failureOf, mayHaveHappened } from '../client/failure';
import type { ClientServices } from '../client/services';
import type { TaskId } from '../client/tasks';
import { isUnreadable } from '../client/tolerant';
import { randomUuid } from '../client/transport';
import { type ActionView, type Ended, makeAction, type Standing as SendStanding } from './action';
import type { ActionAt } from './action-notices';
import { timeOf } from './autopilots';
import {
  contentOf,
  inFront,
  isSameWriting,
  isSendable,
  nothingWritten,
  type Quote,
  Writing,
  without,
  writingOf,
} from './chat-quotes';
import { accountKey, ChatTranscripts, type KeptMessage, keepFile } from './chat-transcripts';
import { ChatUploads, type ImageUpload } from './chat-uploads';
import { ChatList, isGoneBy } from './chats';
import { type DraftImage, filesOf, imageAmong, toStoredImage, UploadedImage } from './draft-image';
import { Environments } from './environment/environments';
import { imageFieldOf } from './image-field';
import { unsentOf, unsentStore } from './unsent';
import { WorkspaceChoice } from './workspace';
import { type PlaceId, placeKey } from './workspace-list';

/** The stop the person asked for of the work that answers now, until the history has been read after that work ended. */
export interface Stop {
  /** The work it stops. */
  readonly task: TaskId;
  /** `asked` while the request is on its way, `taken` once the server took it, `failed` when the work may still go on. */
  readonly state:
    | { readonly status: 'asked' }
    | { readonly status: 'taken' }
    | { readonly status: 'failed'; readonly failure: Failure };
  /** The person's messages the work answers. */
  readonly answers: ReadonlyArray<KeptMessage>;
}

/** Whether a stop is under way, so that none can be asked for beside it. */
export const isUnderWay = ({ state: { status } }: Stop) => status === 'asked' || status === 'taken';

/**
 * How a message stands on the server: `answered` once it has a reply or later messages stand for one, `open` while it is
 * there with none, `waiting` until its turn comes, and `gone` when the server has it no more.
 */
export type Standing = 'answered' | 'open' | 'waiting' | 'gone';

/** A message that waits for its turn. Its files are known only where this phone sent it, as the server names none. */
export interface WaitingMessage extends KeptMessage {
  /** Its turn; undefined while the server has not said which it is. */
  readonly task: TaskId | undefined;
}

/** What is done to a message that waits: it comes back into the field, or it is gone. */
export type TakingOut = 'edit' | 'remove';

/** A message the person asked to take out of those that wait. It is forgotten once the message is out. */
export interface TakeOut {
  readonly to: TakingOut;
  readonly message: WaitingMessage;
  readonly state:
    | { readonly status: 'asked' }
    /** The answer does not say what became of it, which the next reading of the conversation does. */
    | { readonly status: 'unsure'; readonly failure: Failure | undefined }
    /** It still waits. `mayYet` is whether the server may still act on the request. */
    | {
        readonly status: 'kept';
        readonly failure: Failure | undefined;
        readonly mayYet: boolean;
      }
    /** Its turn came first, so the agent has it. */
    | { readonly status: 'too-late' };
}

/** Whether a message is being taken out, so that nothing else can be asked of it. */
export const isTakingOut = (its: TakeOut | undefined) =>
  its?.state.status === 'asked' || its?.state.status === 'unsure';

/** What a reading of the conversation makes of a message that was to be taken out. */
type TakeOutEnd =
  | { readonly is: 'unchanged' }
  | { readonly is: 'removed' }
  /** It is gone. Only the server's draft tells whether it was taken out to edit. */
  | { readonly is: 'to-be-found' }
  /** It is still in the conversation, which the person is told. */
  | { readonly is: 'told'; readonly state: TakeOut['state'] }
  /** Its turn came after the person was told that it waits. */
  | { readonly is: 'forgotten' };

const endOf = ({ to, state }: TakeOut, standing: Standing): TakeOutEnd => {
  const isOpen = state.status === 'unsure' || (state.status === 'kept' && state.mayYet);
  if (!isOpen) return { is: 'unchanged' };
  switch (standing) {
    case 'gone':
      return { is: to === 'remove' ? 'removed' : 'to-be-found' };
    case 'waiting': {
      if (state.status === 'kept') return { is: 'unchanged' };
      const { failure } = state;
      const mayYet = failure === undefined || mayHaveHappened(failure);
      return { is: 'told', state: { status: 'kept', failure, mayYet } };
    }
    case 'open':
    case 'answered':
      return state.status === 'kept'
        ? { is: 'forgotten' }
        : { is: 'told', state: { status: 'too-late' } };
  }
};

/** What the newest reading of a conversation says of the messages that wait. */
export interface ReadWaiting {
  /** The messages the phone knew of before it was read, by ID: what it says of them is newer. */
  readonly known: ReadonlySet<string>;
  /** Those that wait, in the order of the server. */
  readonly turns: ReadonlyArray<QueuedTurn>;
}

/** What the history says of a stop, read after what the agent does. */
export interface AfterStop {
  /** The work the agent has now. */
  readonly task: TaskId | undefined;
  readonly standing: (message: KeptMessage) => Standing;
}

/** What the person has written in one conversation and the server's history does not show yet. */
export interface Outgoing {
  /** The one message on its way. */
  readonly sending: Option.Option<KeptMessage>;
  /**
   * The messages that were there before the one on its way first went out, by ID; undefined until it goes out. The history
   * can have that one before its send is answered, and gives it no ID the phone knows: it comes after all of these.
   */
  readonly sentAfter: ReadonlySet<string> | undefined;
  /** Whether that one is to go into the reply that runs. */
  readonly isSteering: boolean;
  /** Those the server took, until its history has been read since. */
  readonly delivered: ReadonlyArray<KeptMessage>;
  /** Those that wait for their turn, in the order of the server, which leaves them out of the history until then. */
  readonly waiting: ReadonlyArray<WaitingMessage>;
  /** Those sent to go into a reply, by ID. One of them that waits came too late for it. */
  readonly steered: ReadonlySet<string>;
  /** By the ID of the message. */
  readonly takeOuts: ReadonlyMap<string, TakeOut>;
  /** How many sends were started. */
  readonly sends: number;
  readonly stop: Option.Option<Stop>;
  /** How many requests to stop, or to take a message out, have ended, however they did. */
  readonly requestsEnded: number;
  /**
   * The messages put back in the field or removed, by ID: none is put there twice, nor shown in the conversation too, where
   * a reading that began before can still have it.
   */
  readonly returned: ReadonlySet<string>;
  /**
   * Those sent with an image that the server took without saying that it has the image, by ID. The history tells: one that
   * is there without the image never got it.
   */
  readonly imageNotConfirmed: ReadonlySet<string>;
}

/** The message field of one conversation. */
export interface Draft {
  readonly text: string;
  /** The passages quoted over it, each with its note. */
  readonly quotes: ReadonlyArray<Quote>;
  readonly image?: DraftImage;
  /** How that image stands. While it is uploaded, nothing in the field can be changed. */
  readonly upload: ImageUpload;
  /** How the last send stands. One that was refused, or may have been taken, is back in the field. */
  readonly standing: SendStanding<Writing>;
  /** Whether it holds a message that came back as its reply was stopped. */
  readonly isReturned: boolean;
  /** Whether it can be seen and written in, as `ActionView` has it. */
  readonly isAvailable: boolean;
}

const isBlank = (text: string) => text.trim() === '';

/** What a conversation holds that was not sent: a message that did not go, or may not have, or one being written. */
export type UnsentState = 'not-sent' | 'draft';

const unsentState = (
  { input, standing }: ActionView<Writing>,
  upload: ImageUpload,
): UnsentState | undefined => {
  // How the last send ended outlives its text, and says nothing of a field the person has emptied.
  if (input.image === undefined && isBlank(contentOf(input))) return undefined;
  const didNotGo =
    standing.is === 'refused' ||
    standing.is === 'unknown' ||
    // The message waits for its image, so it did not go either.
    upload.is === 'failed' ||
    upload.is === 'unreadable';
  return didNotGo ? 'not-sent' : 'draft';
};

/** A message as the phone keeps it. One without quotes or an image is stored as before there were any. */
const StoredWriting = Schema.Struct({
  text: Writing.fields.text,
  quotes: Schema.optionalKey(Writing.fields.quotes),
  image: Schema.optionalKey(UploadedImage),
  steer: Schema.optionalKey(Schema.Boolean),
}).pipe(
  Schema.decodeTo(
    Schema.toType(Writing),
    SchemaTransformation.transform({
      decode: ({ quotes = [], ...rest }): Writing => ({ ...rest, quotes }),
      encode: (writing) => ({
        text: writing.text,
        ...(writing.quotes.length > 0 && { quotes: writing.quotes }),
        ...toStoredImage(writing.image),
        ...(writing.steer !== undefined && { steer: writing.steer }),
      }),
    }),
  ),
);
export const StoredMessages = unsentOf(StoredWriting);

/** What sending a message is called where its failure is told. */
export const sendName = 'Send a message';

interface Written {
  readonly isReturned: boolean;
  /** The send that was started last, by its ID, and whether the server took it. */
  readonly lastSend: { readonly id: string; readonly isTaken: boolean } | undefined;
  /** `sending` is what `sendMessage` says instead, and `sentAfter` is that of its send. */
  readonly outgoing: Omit<Outgoing, 'sending' | 'sentAfter' | 'isSteering'>;
  /** `sentAfter` of each send the server is not known to have taken, by its ID, which one sent again keeps. */
  readonly sentAfter: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * The messages of stops whose work has ended that had no reply then. The server ends the work before it deletes the
   * message, so a history read in between still has it.
   */
  readonly unanswered: ReadonlyArray<KeptMessage>;
}

const nothing: Written = {
  isReturned: false,
  lastSend: undefined,
  outgoing: {
    delivered: [],
    waiting: [],
    steered: new Set(),
    takeOuts: new Map(),
    sends: 0,
    stop: Option.none(),
    requestsEnded: 0,
    returned: new Set(),
    imageNotConfirmed: new Set(),
  },
  sentAfter: new Map(),
  unanswered: [],
};

interface Held {
  /** Whose words these are; none while no account is shown. */
  readonly account: string | undefined;
  readonly written: ReadonlyMap<string, Written>;
}

/**
 * What the person writes to agents and the replies they stop, by conversation. The phone keeps the unsent text (adr-014
 * decision 15), until it is sent, the account signs out or another signs in, or its conversation is gone. The rest is in
 * memory alone.
 */
export class ChatDrafts extends Context.Service<
  ChatDrafts,
  {
    readonly draft: (place: PlaceId, id: ChatId) => Stream.Stream<Draft>;
    readonly outgoing: (place: PlaceId, id: ChatId) => Stream.Stream<Outgoing>;
    /** The conversations of a place that hold something not sent, read from what the phone keeps. */
    readonly unsent: (place: PlaceId) => Stream.Stream<ReadonlyMap<ChatId, UnsentState>>;
    readonly write: (place: PlaceId, id: ChatId, text: string) => Effect.Effect<void>;
    /** Adds a passage under those there are, unless it is there already. It sends nothing and leaves the text as it is. */
    readonly quote: (place: PlaceId, id: ChatId, quote: Quote) => Effect.Effect<void>;
    readonly noteQuote: (
      place: PlaceId,
      id: ChatId,
      quote: string,
      note: string,
    ) => Effect.Effect<void>;
    readonly removeQuote: (place: PlaceId, id: ChatId, quote: string) => Effect.Effect<void>;
    /**
     * Opens the phone's picker and puts the image in the field, which takes one. It does nothing with one there, or while
     * a message is on its way, as that one may come back with its own.
     */
    readonly pickImage: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
    readonly removeImage: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
    /** Stops the upload of a message about to be sent: nothing goes out, and all of it stays in the field. */
    readonly cancelUpload: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
    /** Puts the words of a message sent before into the field again, in front of what is written there, unless it is there already. */
    readonly writeAgain: (place: PlaceId, id: ChatId, content: string) => Effect.Effect<void>;
    /**
     * Sends what the field holds, once, and empties it. It does nothing while a message is on its way or with nothing
     * written, and goes on when the caller leaves. A message that was not taken, or may not have been, goes back into the
     * field, before what was typed since, and is never sent again but by the person.
     *
     * Its image is uploaded first, with all of it still in the field. The message goes out once the server has the image,
     * so an upload that failed or was stopped sent nothing.
     *
     * The server recognises a message that may have been taken when it is sent again unchanged, so that goes out at once.
     * After a change the person must first check, which the standing says, and `sendChecked` then sends.
     *
     * To `steer` is to add it to the reply that runs. It waits all the same while another message does, which it would
     * otherwise overtake. One that goes out again keeps to what was first asked.
     */
    readonly send: (place: PlaceId, id: ChatId, as?: { steer: boolean }) => Effect.Effect<void>;
    readonly sendChecked: (
      place: PlaceId,
      id: ChatId,
      as?: { steer: boolean },
    ) => Effect.Effect<void>;
    /** The person found the message that may have been taken: it leaves the field, and what was typed since stays. */
    readonly confirm: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
    /** Takes `confirm` back, until something else is written or handed back. */
    readonly undoConfirm: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
    /**
     * Sends `text`, with an image the server has, in a conversation no screen shows yet, and gives how that ended. It posts no notice; `tell` does. Once
     * the server ended the session nothing is sent, and the text waits in the field for the account to sign in again.
     */
    readonly sendFirst: (
      place: PlaceId,
      id: ChatId,
      first: Pick<Writing, 'text' | 'image'>,
    ) => Effect.Effect<Ended>;
    readonly tell: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
    /** The conversation was read: it has what became of the delivered messages known before, and which wait. */
    readonly settle: (place: PlaceId, id: ChatId, read: ReadWaiting) => Effect.Effect<void>;
    /**
     * Takes a message that waits out of the conversation, once, and goes on when the caller leaves. To `edit` it puts it in
     * the field, before what is written there. It does nothing while that is asked already, and to edit, while nothing can
     * be put in the field.
     */
    readonly takeOut: (
      place: PlaceId,
      id: ChatId,
      message: string,
      to: TakingOut,
    ) => Effect.Effect<void>;
    /**
     * Says what became of those in `asked` whose answer did not: the ones of `Outgoing` before the conversation was read.
     * One to edit that is gone goes into the field only if the server kept it for that, as it may have been removed
     * elsewhere.
     */
    readonly endTakeOuts: (
      place: PlaceId,
      id: ChatId,
      after: {
        readonly asked: ReadonlyMap<string, TakeOut>;
        readonly standing: AfterStop['standing'];
      },
    ) => Effect.Effect<void>;
    /**
     * Asks the server once to stop `task`. It does nothing while a stop is on its way, and goes on when the caller leaves.
     * A message the server hands back goes into the field, before what is written there.
     */
    readonly stop: (
      place: PlaceId,
      id: ChatId,
      stop: Pick<Stop, 'task' | 'answers'>,
    ) => Effect.Effect<void>;
    /**
     * Ends a stop once its work has ended. A message it was to answer that the server has no more goes back into the field:
     * the server deletes it as it hands it back, and says so in one reply, which can be lost. One that is there without a
     * reply can still be deleted, so later calls look for it again.
     */
    readonly endStop: (place: PlaceId, id: ChatId, after: AfterStop) => Effect.Effect<void>;
    /** The conversation is gone: the phone no longer keeps its text, which can still be read until the app ends. */
    readonly removeStored: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
    /** The person deleted the conversation: all they had written there goes, from the field and from the phone. */
    readonly discard: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
  }
>()('chats/ChatDrafts') {}

const personMessage = (
  id: string,
  text: string,
  at: number | undefined,
  files: KeptMessage['files'],
): KeptMessage => ({
  id,
  from: 'person',
  form: 'message',
  failure: undefined,
  stopped: undefined,
  text,
  at,
  files,
});

/** A message as it goes back into the field. */
type Returning = Pick<KeptMessage, 'id' | 'text' | 'files'>;

/** Notes messages as handed back, but those that are blank or were before, and gives the rest. For `handBack` alone. */
const noteReturned = (
  now: Written,
  messages: ReadonlyArray<Returning>,
  isStop: boolean,
): readonly [ReadonlyArray<Returning>, Written] => {
  const { returned } = now.outgoing;
  const back = messages.filter(({ id, text }) => !returned.has(id) && !isBlank(text));
  if (back.length === 0) return [[], now];
  return [
    back,
    {
      ...now,
      isReturned: now.isReturned || isStop,
      outgoing: {
        ...now.outgoing,
        returned: new Set([...returned, ...back.map(({ id }) => id)]),
      },
    },
  ];
};

/** A message the server hands back to the field with the answer `reply`; undefined when it hands none back. */
const handedBack = ({
  cancelled_chat_message: handed,
}: typeof StoppedReply.Type): Returning | undefined =>
  handed?.restore_to_input
    ? { id: handed.message_id, text: handed.content, files: filesIn(handed) }
    : undefined;
const filesIn = ({
  attachments,
}: Pick<
  NonNullable<(typeof StoppedReply.Type)['cancelled_chat_message']>,
  'attachments'
>): KeptMessage['files'] =>
  (attachments ?? []).map((file) => (isUnreadable(file) ? file : keepFile(file)));

const withoutTakeOut = (now: Written, message: string): Written => ({
  ...now,
  outgoing: {
    ...now.outgoing,
    takeOuts: new Map([...now.outgoing.takeOuts].filter(([id]) => id !== message)),
  },
});
/** Without a message that is out of those that wait. */
const withoutWaiting = (now: Written, message: string): Written => {
  const after = withoutTakeOut(now, message);
  const waiting = after.outgoing.waiting.filter(({ id }) => id !== message);
  return { ...after, outgoing: { ...after.outgoing, waiting } };
};
const withTakeOut = (now: Written, its: TakeOut): Written => ({
  ...now,
  outgoing: {
    ...now.outgoing,
    takeOuts: new Map(now.outgoing.takeOuts).set(its.message.id, its),
  },
});

export const layer = Layer.effect(
  ChatDrafts,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const list = yield* ChatList;
    const environments = yield* Environments;
    const uploads = yield* ChatUploads;
    const transcripts = yield* ChatTranscripts;
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;
    const state = yield* SubscriptionRef.make<Held>({ account: undefined, written: new Map() });
    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) => {
        const account = view.status === 'ready' ? accountKey(view.owner) : undefined;
        return SubscriptionRef.update(state, (now) =>
          now.account === account ? now : { account, written: new Map() },
        );
      }),
    );

    const keyOf = (place: PlaceId, id: ChatId) => `${placeKey(place)}/${id}`;
    const writtenIn = (held: Held, place: PlaceId, id: ChatId) =>
      held.written.get(keyOf(place, id)) ?? nothing;
    /** Changes one conversation's, unless its account is no longer the one shown, and gives what `by` gives beside it. */
    const modify = <A>(
      place: PlaceId,
      id: ChatId,
      otherwise: A,
      by: (now: Written) => readonly [A, Written],
    ) =>
      SubscriptionRef.modify(state, (held): [A, Held] => {
        if (held.account !== accountKey(place.owner)) return [otherwise, held];
        const before = writtenIn(held, place, id);
        const [given, after] = by(before);
        const next =
          after === before
            ? held
            : { ...held, written: new Map(held.written).set(keyOf(place, id), after) };
        return [given, next];
      });
    /** The same, and says whether anything changed. */
    const change = (place: PlaceId, id: ChatId, by: (now: Written) => Written) =>
      modify(place, id, false, (now) => {
        const after = by(now);
        return [after !== now, after];
      });

    // The server answers a second request with the same ID, text and conversation as it did the first, with no second
    // message, and refuses another text or other files under that ID (upstream `server/internal/service/chat_submission.go`, read at
    // Multica v0.15.0 `2e230d5e` and v0.19.2).
    const sendMessage = yield* makeAction<Writing>({
      name: sendName,
      past: 'sent',
      initial: nothingWritten,
      isReady: isSendable,
      isSame: isSameWriting,
      leavesField: { restore: (sent, now) => inFront([sent], now), without },
      stored: unsentStore(environments, 'unsent-messages', StoredMessages),
      repeats: 'recognised-by-key',
      send: ({ place, target }, writing, submission) =>
        Effect.gen(function* () {
          const text = contentOf(writing);
          const id = ChatId.make(target);
          const startedAt = yield* Clock.currentTimeMillis;
          const shown = Option.match(yield* transcripts.held(place, id), {
            onNone: () => [],
            onSome: ({ messages }) => messages,
          });
          yield* change(place, id, (now) => ({
            ...now,
            isReturned: false,
            lastSend: { id: submission, isTaken: false },
            outgoing: {
              ...now.outgoing,
              sends: now.outgoing.sends + 1,
              // The person has read by now that it was too late.
              takeOuts: new Map(
                [...now.outgoing.takeOuts].filter(([, { state }]) => state.status !== 'too-late'),
              ),
            },
            // One sent again can be among those shown by now.
            sentAfter: now.sentAfter.has(submission)
              ? now.sentAfter
              : new Map(now.sentAfter).set(
                  submission,
                  new Set(
                    [...shown, ...now.outgoing.delivered, ...now.outgoing.waiting].map(
                      (its) => its.id,
                    ),
                  ),
                ),
          }));
          const files = filesOf(writing.image);
          const { steer = false } = writing;
          const { message_id, message_created_at, attachment_ids, queued, task_id } =
            yield* sendChatMessage(place.workspace, id, {
              content: text,
              submission,
              files: files.map((file) => file.id),
              steer,
            });
          const isConfirmed = files.every((file) => attachment_ids?.includes(file.id));
          const taken = personMessage(
            message_id,
            text,
            timeOf(message_created_at) ?? startedAt,
            // Without an answer to it, the history tells.
            isConfirmed || attachment_ids == null ? files : [],
          );
          // Before the action ends, so that at no moment is the message neither on its way nor delivered.
          yield* change(place, id, (now) =>
            // The account may have left and come back.
            now.lastSend?.id === submission
              ? {
                  ...now,
                  lastSend: { id: submission, isTaken: true },
                  sentAfter: new Map([...now.sentAfter].filter(([its]) => its !== submission)),
                  outgoing: {
                    ...now.outgoing,
                    ...(queued
                      ? {
                          waiting: [
                            ...now.outgoing.waiting.filter((its) => its.id !== message_id),
                            { ...taken, task: task_id ?? undefined },
                          ],
                        }
                      : { delivered: [...now.outgoing.delivered, taken] }),
                    steered: steer
                      ? new Set([...now.outgoing.steered, message_id])
                      : now.outgoing.steered,
                    imageNotConfirmed: isConfirmed
                      ? now.outgoing.imageNotConfirmed
                      : new Set([...now.outgoing.imageNotConfirmed, message_id]),
                  },
                }
              : now,
          );
        }),
    });
    const at = (place: PlaceId, id: ChatId): ActionAt => ({ place, target: id });
    const imageField = imageFieldOf(uploads, sendMessage, ({ image: _, ...rest }) => rest);

    /** Whether the server has the conversation no more, or not for this person. */
    const isGone = (place: PlaceId, id: ChatId) =>
      readChatMessages(place.workspace, id, Option.none()).pipe(
        Effect.as(false),
        Effect.catch(({ failure }) => Effect.succeed(isGoneBy(failure))),
        Effect.provide(client),
      );
    // Texts whose conversation went while no page showed it. The list alone does not tell: it can lack one made a moment
    // ago. As it has just loaded, a refusal is of the conversation and not of the account.
    yield* Effect.forkScoped(
      list.view.pipe(
        Stream.flatMap((view) => {
          if (view.status !== 'ready' || Option.isNone(view.copy) || view.restored)
            return Stream.empty;
          const { owner, workspace, generation, copy } = view;
          return Stream.succeed({ copy: copy.value, place: { owner, workspace, generation } });
        }),
        // Changes to a list held are not another load.
        Stream.changesWith(
          (a, b) => placeKey(a.place) === placeKey(b.place) && a.copy.loadedAt === b.copy.loadedAt,
        ),
        Stream.runForEach(({ copy, place }) =>
          Effect.gen(function* () {
            const listed = new Set<string>(copy.chats.map(({ id }) => id));
            for (const target of yield* sendMessage.storedIn(place))
              if (!listed.has(target) && (yield* isGone(place, ChatId.make(target))))
                yield* sendMessage.removeStored({ place, target });
          }),
        ),
      ),
    );

    /** What `part` makes of one conversation's, again after each change of it. */
    const watch = <A>(
      place: PlaceId,
      id: ChatId,
      part: (field: Omit<Draft, 'isReturned'>, written: Written) => A,
    ) =>
      Stream.merge(
        // By itself, so that a field shows a change of it at once.
        sendMessage.view(at(place, id)),
        Stream.merge(SubscriptionRef.changes(state), imageField.changes),
      ).pipe(
        Stream.mapEffect(() =>
          Effect.gen(function* () {
            // The send first: what it changes here, it changes before it ends.
            const { input, standing, isAvailable } = yield* sendMessage.now(at(place, id));
            return part(
              { ...input, standing, isAvailable, upload: yield* imageField.now(at(place, id)) },
              writtenIn(yield* SubscriptionRef.get(state), place, id),
            );
          }),
        ),
        Stream.changesWith((a, b) => Equal.equals(a, b)),
      );
    /** Puts messages in front of what the field holds, and says so where more than its one image came together. */
    const putBack = (place: PlaceId, id: ChatId, messages: ReadonlyArray<Writing>) =>
      Effect.gen(function* () {
        let images = 0;
        yield* sendMessage.edit(at(place, id), ({ input }) => {
          images = [...messages, input].filter(({ image }) => image !== undefined).length;
          return inFront(messages, input);
        });
        if (images > 1) yield* imageField.leftOut(at(place, id));
      });
    /**
     * Hands messages back to the field, before what is written there, each once. `by` says which, and what else changes.
     *
     * The text of a field is the action's and what was handed back is noted here, so this is several steps, and the only
     * way to take them. The note is first, as it is what keeps a message from going back twice. For a moment it stands
     * without the text, but nothing can end this in between.
     *
     * The server had each of them, so one that may have been sent was. It must not go out under its first ID again: the
     * server keeps the ID of a message it has deleted, and would answer as if it had the message, which nobody then gets
     * (upstream `server/internal/service/chat_submission.go`, read at Multica v0.15.0 `2e230d5e` and v0.19.2).
     * For the same reason `undoConfirm` must not bring that ID back: the edit, which always changes the text, ends it.
     */
    const handBack = (
      place: PlaceId,
      id: ChatId,
      by: (now: Written) => readonly [ReadonlyArray<Returning>, Written],
      { isStop }: { readonly isStop: boolean },
    ) =>
      modify<ReadonlyArray<Returning>>(place, id, [], (now) => {
        const [messages, after] = by(now);
        return noteReturned(after, messages, isStop);
      }).pipe(
        Effect.flatMap((messages) =>
          messages.length === 0
            ? Effect.void
            : Effect.andThen(
                // The history gives a text without the space around it.
                sendMessage.settleOnly(at(place, id), (sent) =>
                  messages.some(({ text }) => text.trim() === contentOf(sent).trim()),
                ),
                putBack(
                  place,
                  id,
                  messages.map(({ id, text, files }) => {
                    const its = imageAmong(files);
                    return { ...writingOf(text, id), ...(its !== undefined && { image: its }) };
                  }),
                ),
              ),
        ),
        Effect.uninterruptible,
      );

    /**
     * Changes what the person can see in a field, unless its image is uploaded, as what goes out is what they sent. Once
     * that is empty, nothing handed back is in it any more.
     */
    const editWriting = (place: PlaceId, id: ChatId, by: (now: Writing) => Writing) =>
      Effect.gen(function* () {
        yield* imageField.edit(at(place, id), ({ input, isAvailable }) =>
          isAvailable ? by(input) : input,
        );
        const { input, isAvailable } = yield* sendMessage.now(at(place, id));
        if (isAvailable && contentOf(input) === '')
          yield* change(place, id, (now) => (now.isReturned ? { ...now, isReturned: false } : now));
      });

    const attemptStop = (place: PlaceId, id: ChatId, task: TaskId) =>
      Effect.gen(function* () {
        const end = yield* Effect.exit(stopChatWork(place.workspace, task));
        const handed = Exit.isSuccess(end) ? handedBack(end.value) : undefined;
        const by = (now: Written): readonly [ReadonlyArray<Returning>, Written] => {
          const { outgoing } = now;
          const state: Stop['state'] = Exit.isSuccess(end)
            ? { status: 'taken' }
            : { status: 'failed', failure: failureOf(end.cause) };
          const ended: Written = {
            ...now,
            outgoing: {
              ...outgoing,
              // The history can have told of its end before.
              stop: Option.map(outgoing.stop, (its) =>
                its.task === task ? { ...its, state } : its,
              ),
              requestsEnded: outgoing.requestsEnded + 1,
            },
          };
          return [handed === undefined ? [] : [handed], ended];
        };
        yield* handBack(place, id, by, { isStop: true });
      }).pipe(Effect.provide(client));

    const isSentAs = (text: string) => (sent: Writing) => contentOf(sent).trim() === text.trim();
    /** A message is out of those that wait: removed, or back in the field with what the server gave of it. */
    const removed = (place: PlaceId, id: ChatId, message: Returning) =>
      change(place, id, (now) => {
        const after = withoutWaiting(now, message.id);
        const returned = new Set([...after.outgoing.returned, message.id]);
        return { ...after, outgoing: { ...after.outgoing, returned } };
      }).pipe(
        // Its text may be in the field too. As in `handBack`, its first ID must not go out again.
        Effect.andThen(sendMessage.forget(at(place, id), isSentAs(message.text))),
        Effect.uninterruptible,
      );
    const takenBack = (place: PlaceId, id: ChatId, message: Returning) =>
      handBack(place, id, (now) => [[message], withoutWaiting(now, message.id)], {
        isStop: false,
      }).pipe(
        // The server would otherwise give it to another client too. It has done no harm when this fails.
        Effect.andThen(Effect.ignore(dropDraftRestore(place.workspace, id, message.id))),
      );

    const attemptTakeOut = (
      place: PlaceId,
      id: ChatId,
      asked: TakeOut & { readonly task: TaskId },
    ) =>
      Effect.gen(function* () {
        const { to, message, task } = asked;
        const end = yield* Effect.exit(takeOutQueued(place.workspace, id, task, to));
        const handed = Exit.isSuccess(end) ? handedBack(end.value) : undefined;
        if (Exit.isSuccess(end) && to === 'remove') yield* removed(place, id, message);
        else if (handed !== undefined) yield* takenBack(place, id, handed);
        else
          yield* change(place, id, (now) =>
            withTakeOut(now, {
              to,
              message,
              state: {
                status: 'unsure',
                failure: Exit.isSuccess(end) ? undefined : failureOf(end.cause),
              },
            }),
          );
        yield* change(place, id, (now) => ({
          ...now,
          outgoing: { ...now.outgoing, requestsEnded: now.outgoing.requestsEnded + 1 },
        }));
      }).pipe(Effect.provide(client));

    /** The messages to edit whose text is looked for, so that none is looked for twice at once. */
    const lookedFor = new Set<string>();
    /** Puts a message to edit that is gone in the field, if the server kept it for that. The next reading asks again after a failure. */
    const lookFor = (place: PlaceId, id: ChatId, message: WaitingMessage) =>
      Effect.suspend(() => {
        const key = `${keyOf(place, id)}/${message.id}`;
        if (lookedFor.has(key)) return Effect.void;
        lookedFor.add(key);
        return Effect.gen(function* () {
          const { restores } = yield* readDraftRestores(place.workspace, id);
          const its = restores.find(
            (one): one is typeof DraftRestore.Type => !isUnreadable(one) && one.id === message.id,
          );
          yield* its === undefined
            ? change(place, id, (now) => withoutWaiting(now, message.id))
            : takenBack(place, id, { id: its.id, text: its.content, files: filesIn(its) });
        }).pipe(
          Effect.ignore,
          Effect.ensuring(Effect.sync(() => lookedFor.delete(key))),
          Effect.provide(client),
        );
      });

    /** Sends by `go` what the field then holds, as what the person asked for. */
    const sendAs =
      (place: PlaceId, id: ChatId, steer: boolean, go: (at: ActionAt) => Effect.Effect<void>) =>
      (to: ActionAt) =>
        Effect.gen(function* () {
          const { waiting } = writtenIn(yield* SubscriptionRef.get(state), place, id).outgoing;
          const steers = steer && waiting.length === 0;
          yield* sendMessage.edit(to, ({ input }) => {
            if ((input.steer === true) === steers) return input;
            const { steer: _, ...rest } = input;
            return steers ? { ...rest, steer: true } : rest;
          });
          yield* go(to);
        });

    return ChatDrafts.of({
      draft: (place, id) =>
        watch(
          place,
          id,
          (field, { isReturned }): Draft => ({
            ...field,
            isReturned: field.isAvailable && isReturned,
          }),
        ),
      outgoing: (place, id) =>
        watch(
          place,
          id,
          ({ standing }, { outgoing, lastSend, sentAfter }): Outgoing => ({
            ...outgoing,
            sentAfter: standing.is === 'running' ? sentAfter.get(standing.sent.key) : undefined,
            isSteering: standing.is === 'running' && standing.sent.input.steer === true,
            // Delivered already, when the server took it and the send is about to end.
            sending:
              standing.is === 'running' && !(lastSend?.isTaken && lastSend.id === standing.sent.key)
                ? Option.some(
                    personMessage(
                      standing.sent.key,
                      contentOf(standing.sent.input),
                      standing.sent.at,
                      filesOf(standing.sent.input.image),
                    ),
                  )
                : Option.none(),
          }),
        ),
      unsent: (place) =>
        // The images are read below: their changes are here only to read them again.
        Stream.zipLatestWith(sendMessage.viewsIn(place), imageField.changes, (views) => views).pipe(
          Stream.mapEffect((views) =>
            Effect.map(
              Effect.forEach(views, ([target, view]) =>
                Effect.map(imageField.now({ place, target }), (upload) => {
                  const state = unsentState(view, upload);
                  return state === undefined ? [] : [[ChatId.make(target), state] as const];
                }),
              ),
              (states): ReadonlyMap<ChatId, UnsentState> => new Map(states.flat()),
            ),
          ),
          Stream.changesWith((a, b) => Equal.equals(a, b)),
        ),
      write: (place, id, text) =>
        editWriting(place, id, (now) => (now.text === text ? now : { ...now, text })),
      quote: (place, id, quote) =>
        editWriting(place, id, (now) =>
          now.quotes.some((its) => its.id === quote.id)
            ? now
            : { ...now, quotes: [...now.quotes, quote] },
        ),
      noteQuote: (place, id, quote, note) =>
        editWriting(place, id, (now) =>
          now.quotes.some((its) => its.id === quote && its.note !== note)
            ? {
                ...now,
                quotes: now.quotes.map((its) => (its.id === quote ? { ...its, note } : its)),
              }
            : now,
        ),
      removeQuote: (place, id, quote) =>
        editWriting(place, id, (now) =>
          now.quotes.some((its) => its.id === quote)
            ? { ...now, quotes: now.quotes.filter((its) => its.id !== quote) }
            : now,
        ),
      writeAgain: (place, id, content) =>
        Effect.flatMap(randomUuid, (key) =>
          editWriting(place, id, (now) => {
            const again = writingOf(content, key);
            const isThere =
              now.text.startsWith(again.text) &&
              again.quotes.every((quote) =>
                now.quotes.some(
                  (its) => its.excerpt === quote.excerpt && its.note.trim() === quote.note,
                ),
              );
            return isThere ? now : inFront([again], now);
          }),
        ),
      pickImage: (place, id) => imageField.pick(at(place, id)),
      removeImage: (place, id) => imageField.remove(at(place, id)),
      cancelUpload: (place, id) => imageField.cancel(at(place, id)),
      send: (place, id, { steer } = { steer: false }) =>
        imageField.send(at(place, id), id, sendAs(place, id, steer, sendMessage.start)),
      sendChecked: (place, id, { steer } = { steer: false }) =>
        imageField.send(at(place, id), id, sendAs(place, id, steer, sendMessage.startChecked)),
      confirm: (place, id) => sendMessage.settle(at(place, id)),
      undoConfirm: (place, id) => sendMessage.undo(at(place, id)),
      sendFirst: (place, id, first) =>
        Effect.andThen(
          // Not `write`, which does nothing once the server ended the session.
          sendMessage.edit(at(place, id), () => ({ ...first, quotes: [] })),
          sendMessage.startAndWait(at(place, id)),
        ),
      tell: (place, id) => sendMessage.tell(at(place, id)),
      settle: (place, id, { known, turns }) =>
        Effect.asVoid(
          change(place, id, (now) => {
            const { delivered, waiting, returned } = now.outgoing;
            const before = new Map([...delivered, ...waiting].map((its) => [its.id, its]));
            const told = turns.flatMap((turn): ReadonlyArray<WaitingMessage> => {
              // One of a wakeup is no message, and its text is not the person's.
              if (turn.wakeup_id || !turn.message_id) return [];
              const its = before.get(turn.message_id);
              return [
                {
                  ...personMessage(
                    turn.message_id,
                    turn.content ?? its?.text ?? '',
                    timeOf(turn.created_at) ?? its?.at,
                    its?.files ?? [],
                  ),
                  task: turn.task_id,
                },
              ];
            });
            const isTold = new Set(told.map((its) => its.id));
            const isNewer = (its: KeptMessage) => !known.has(its.id) && !isTold.has(its.id);
            return {
              ...now,
              outgoing: {
                ...now.outgoing,
                delivered: delivered.filter(isNewer),
                waiting: [...told, ...waiting.filter(isNewer)].filter(
                  (its) => !returned.has(its.id),
                ),
              },
            };
          }),
        ),
      takeOut: (place, id, message, to) =>
        Effect.gen(function* () {
          if (to === 'edit') {
            const { isAvailable } = yield* sendMessage.now(at(place, id));
            const { is } = yield* imageField.now(at(place, id));
            if (!isAvailable || is === 'uploading') return;
          }
          // In one step, so that a second tap finds the first one's request on its way.
          const asked = yield* modify<(TakeOut & { readonly task: TaskId }) | undefined>(
            place,
            id,
            undefined,
            (now) => {
              const its = now.outgoing.waiting.find((one) => one.id === message);
              if (its?.task === undefined || isTakingOut(now.outgoing.takeOuts.get(message)))
                return [undefined, now];
              const takeOut: TakeOut = { to, message: its, state: { status: 'asked' } };
              return [{ ...takeOut, task: its.task }, withTakeOut(now, takeOut)];
            },
          );
          if (asked !== undefined)
            yield* Effect.forkIn(Effect.interruptible(attemptTakeOut(place, id, asked)), scope);
        }).pipe(Effect.uninterruptible),
      endTakeOuts: (place, id, { asked, standing }) =>
        Effect.forEach(
          asked,
          ([message, its]) => {
            const end = endOf(its, standing(its.message));
            /** Unless it was asked again since. */
            const ifStill = (by: (now: Written) => Written) =>
              change(place, id, (now) =>
                now.outgoing.takeOuts.get(message) === its ? by(now) : now,
              );
            switch (end.is) {
              case 'unchanged':
                return Effect.void;
              case 'removed':
                return Effect.asVoid(removed(place, id, its.message));
              case 'to-be-found':
                return Effect.asVoid(Effect.forkIn(lookFor(place, id, its.message), scope));
              case 'told':
                return Effect.asVoid(
                  ifStill((now) => withTakeOut(now, { ...its, state: end.state })),
                );
              case 'forgotten':
                return Effect.asVoid(ifStill((now) => withoutTakeOut(now, message)));
            }
          },
          { discard: true },
        ),
      stop: (place, id, { task, answers }) =>
        Effect.gen(function* () {
          // In one step, so that a second tap finds the first one's request on its way.
          const started = yield* change(place, id, (now) =>
            Option.exists(now.outgoing.stop, isUnderWay)
              ? now
              : {
                  ...now,
                  outgoing: {
                    ...now.outgoing,
                    stop: Option.some({ task, answers, state: { status: 'asked' } }),
                  },
                },
          );
          if (started)
            yield* Effect.forkIn(Effect.interruptible(attemptStop(place, id, task)), scope);
        }).pipe(Effect.uninterruptible),
      endStop: (place, id, { task, standing }) =>
        handBack(
          place,
          id,
          (now) => {
            const stop = Option.getOrUndefined(now.outgoing.stop);
            const hasEnded = stop !== undefined && stop.task !== task;
            if (!hasEnded && now.unanswered.length === 0) return [[], now];
            const messages = [...now.unanswered, ...(hasEnded ? stop.answers : [])];
            return [
              messages.filter((message) => standing(message) === 'gone'),
              {
                ...now,
                outgoing: { ...now.outgoing, stop: hasEnded ? Option.none() : now.outgoing.stop },
                unanswered: messages.filter((message) => standing(message) === 'open'),
              },
            ];
          },
          { isStop: true },
        ),
      removeStored: (place, id) => sendMessage.removeStored(at(place, id)),
      discard: (place, id) =>
        Effect.gen(function* () {
          yield* imageField.forget(at(place, id));
          yield* editWriting(place, id, () => nothingWritten);
          yield* sendMessage.removeStored(at(place, id));
        }),
    });
  }),
);
