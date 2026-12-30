import { Clock, DateTime, Effect, Option, Queue, Schema, Stream, SubscriptionRef } from 'effect';
import { type ChatId, readChatMessages } from '../client/chats';
import type { ClientFailure, Failure } from '../client/failure';
import { heldAt } from '../client/retry';
import { ChatTranscripts, type Transcript, withEarlier, withNewest } from './chat-transcripts';
import { ChatList, chatKinds, quietChatTypes } from './chats';
import { type LiveEvent, LiveEvents } from './live-events';
import { keepLoaded, type PageLoad, pageOpens } from './page-load';
import { type PlaceId, placeKey } from './workspace-list';

/** Whose event it is. A task names its conversation only when it answers in one. */
const ChatEvent = Schema.Struct({ payload: Schema.Struct({ chat_session_id: Schema.String }) });
const decodeEvent = Schema.decodeUnknownOption(ChatEvent, { errors: 'all' });

/** What changes the list alone, beside `quietChatTypes`. */
const listOnly: ReadonlyArray<string> = ['chat:session_read', 'chat:session_updated'];

/**
 * Whether an event may change what is written in the conversation `id`. One of a chat that does not say whose may be its
 * own; a task that does not is no chat's.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const isAbout =
  (id: ChatId) =>
  ({ type, frame }: LiveEvent) => {
    if (quietChatTypes.includes(type) || listOnly.includes(type)) return false;
    return Option.match(decodeEvent(frame), {
      onNone: () => type.startsWith('chat:'),
      onSome: ({ payload }) => payload.chat_session_id === id,
    });
  };

/** Whether a failure says that the conversation is not this person's to read any more. */
const isGoneBy = ({ kind }: Failure) => kind === 'not-allowed' || kind === 'not-found';

/** The part before the messages held: whether it loads, how its load failed, and the time a tap was held back until. */
type Earlier = PageLoad;
const noEarlier: Earlier = { loading: false, failure: Option.none(), heldUntil: Option.none() };

interface Held extends PageLoad {
  readonly transcript: Option.Option<Transcript>;
  /** Whether the newest messages loaded since the page opened, so they are not only what was held before. */
  readonly isCurrent: boolean;
  readonly earlier: Earlier;
}

/** An open conversation. */
export interface OpenChat extends Held {
  /** The server no longer has the conversation, or no longer lets this person read it, so nothing of it is held. */
  readonly isGone: boolean;
  readonly tryAgain: () => void;
  /** Loads the messages before those held. It does nothing while it runs, or with none before them. */
  readonly showEarlier: () => void;
  /** The newest messages are before the person, so the conversation is read. */
  readonly seen: () => void;
}

/**
 * The messages of one conversation, for as long as its page is open. What was loaded before shows at once, then the newest
 * part loads again: as the page opens, after an event of this conversation, and whenever `keepLoaded` says so.
 */
export const openChat = (place: PlaceId, id: ChatId) =>
  Effect.gen(function* () {
    const list = yield* ChatList;
    const transcripts = yield* ChatTranscripts;
    const live = yield* LiveEvents;
    const state = yield* SubscriptionRef.make<Held>({
      ...pageOpens,
      transcript: yield* transcripts.held(place, id),
      isCurrent: false,
      earlier: noEarlier,
    });

    /** Changes the messages held, here and for the next time the conversation opens. */
    const change = (by: (now: Held) => Partial<Held>) =>
      Effect.flatMap(
        SubscriptionRef.updateAndGet(state, (now) => ({ ...now, ...by(now) })),
        ({ transcript }) =>
          Option.match(transcript, {
            onNone: () => transcripts.forget(place, id),
            onSome: (its) => transcripts.keep(place, id, its),
          }),
      );
    /** Nothing loaded of a conversation stays once the server refuses it. */
    const loseIfRefused = ({ failure }: ClientFailure) =>
      isGoneBy(failure)
        ? change(() => ({ transcript: Option.none(), isCurrent: false, earlier: noEarlier }))
        : Effect.void;

    const askNow = yield* keepLoaded({
      place: placeKey(place),
      list: list.view,
      held: state,
      isMissing: ({ isCurrent }) => !isCurrent,
      events: Stream.filter(live.events(...chatKinds), isAbout(id)),
      read: Effect.gen(function* () {
        const part = yield* readChatMessages(place.workspace, id, Option.none()).pipe(
          Effect.tapError(loseIfRefused),
        );
        const loadedAt = yield* Clock.currentTimeMillis;
        // In one step with what is held then: earlier messages may have come while this was read.
        yield* change(({ transcript, earlier }) => ({
          transcript: Option.some(withNewest(transcript, part, loadedAt)),
          isCurrent: true,
          // What kept them from loading may be over.
          earlier: { ...earlier, failure: Option.none(), heldUntil: Option.none() },
        }));
        return {};
      }),
    });

    const loadEarlier = Effect.gen(function* () {
      const { transcript, earlier } = yield* SubscriptionRef.get(state);
      const from = Option.flatMap(transcript, (its) => its.earlier);
      if (Option.isNone(from)) return;
      const hold = heldAt(Option.getOrUndefined(earlier.failure), yield* DateTime.now);
      const update = (by: Partial<Earlier>) =>
        SubscriptionRef.update(state, (now) => ({ ...now, earlier: { ...now.earlier, ...by } }));
      if (Option.isSome(hold)) return yield* update({ heldUntil: hold });
      yield* update({ loading: true, heldUntil: Option.none() });
      const read = yield* Effect.result(readChatMessages(place.workspace, id, from));
      if (read._tag === 'Failure') {
        yield* update({ loading: false, failure: Option.some(read.failure.failure) });
        // The newest part then says whether the conversation is lost.
        return yield* isGoneBy(read.failure.failure) ? askNow : Effect.void;
      }
      yield* change((now) => ({
        transcript: Option.map(now.transcript, (its) => withEarlier(its, from.value, read.success)),
        earlier: noEarlier,
      }));
    });

    // The newest message the server was told is read. One that failed is told again after the next load.
    let told: string | undefined;
    const tellRead = Effect.gen(function* () {
      const { transcript, isCurrent } = yield* SubscriptionRef.get(state);
      const newest = Option.getOrUndefined(transcript)?.messages.at(-1)?.id;
      if (!isCurrent || newest === undefined || newest === told) return;
      if (yield* list.markRead(place, id)) told = newest;
    });

    // Each holds one waiting tap at most, and what one starts runs apart from the other's.
    const starter = (effect: Effect.Effect<void, never, Effect.Services<typeof loadEarlier>>) =>
      Effect.gen(function* () {
        const taps = yield* Queue.sliding<void>(1);
        yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(taps), effect)));
        return () => {
          Queue.offerUnsafe(taps, undefined);
        };
      });
    const tryAgain = yield* starter(askNow);
    const seen = yield* starter(tellRead);
    const showEarlier = yield* starter(loadEarlier);
    return Stream.map(
      SubscriptionRef.changes(state),
      (held): OpenChat => ({
        ...held,
        isGone: Option.exists(held.failure, isGoneBy),
        tryAgain,
        showEarlier,
        seen,
      }),
    );
  });
