import {
  Clock,
  DateTime,
  Duration,
  Effect,
  Option,
  Queue,
  Schema,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type ChatId, readChatMessages, readChatWork } from '../client/chats';
import type { ClientFailure, Failure } from '../client/failure';
import { LiveConnection } from '../client/live';
import { canTryAgain, heldAt } from '../client/retry';
import { DeviceSignals, returnsAfter } from '../client/signals';
import { ChatDrafts, type Outgoing } from './chat-drafts';
import { ChatTranscripts, type Transcript, withEarlier, withNewest } from './chat-transcripts';
import { ChatList, chatKinds, quietChatTypes } from './chats';
import { type LiveEvent, LiveEvents } from './live-events';
import { loadPolicy } from './load-policy';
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
    // Work that starts with no message to tell of it, as a second try of a reply that failed does.
    const startsWork = type === 'task:queued';
    if ((quietChatTypes.includes(type) && !startsWork) || listOnly.includes(type)) return false;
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
  /** Whether the agent had something to do here when they loaded. */
  readonly isWorking: boolean;
  readonly earlier: Earlier;
}

/**
 * Whether the agent has something to do in a conversation. A message the server took is work too: the load after it may not
 * have ended, or have failed, and so not have told of the work.
 */
export const hasWork = (
  { isWorking }: Pick<Held, 'isWorking'>,
  { delivered }: Pick<Outgoing, 'delivered'>,
) => isWorking || delivered.length > 0;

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
 * part loads again: as the page opens, after an event of this conversation, on every return to the app, and whenever
 * `keepLoaded` says so.
 */
export const openChat = (place: PlaceId, id: ChatId) =>
  Effect.gen(function* () {
    const list = yield* ChatList;
    const transcripts = yield* ChatTranscripts;
    const drafts = yield* ChatDrafts;
    const live = yield* LiveEvents;
    const connection = yield* LiveConnection;
    const signals = yield* DeviceSignals;
    const state = yield* SubscriptionRef.make<Held>({
      ...pageOpens,
      transcript: yield* transcripts.held(place, id),
      isCurrent: false,
      isWorking: false,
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
        ? change(() => ({
            transcript: Option.none(),
            isCurrent: false,
            isWorking: false,
            earlier: noEarlier,
          }))
        : Effect.void;

    /**
     * The newest messages and what the agent does, read while no message is on its way. The server can hold a message it has
     * not yet answered for, which would then stand beside itself as one being sent.
     */
    const readBetweenSends = Effect.gen(function* () {
      const outgoing = drafts.outgoing(place, id);
      while (true) {
        const before = yield* Stream.runHead(
          Stream.filter(outgoing, ({ sending }) => Option.isNone(sending)),
        );
        // The work first: the server saves a reply and ends its work in one step, so the messages read after work that
        // ended have its reply. Read together, they could miss it, and nothing would ask again.
        const work = yield* readChatWork(place.workspace, id);
        const part = yield* readChatMessages(place.workspace, id, Option.none());
        const after = yield* Stream.runHead(outgoing);
        if (
          Option.isSome(before) &&
          Option.isSome(after) &&
          before.value.sends === after.value.sends
        )
          return { part, work, delivered: before.value.delivered };
      }
    });
    /** A send that ended, however it did: the history then says what the server has. */
    const sendsEnded = drafts.outgoing(place, id).pipe(
      Stream.filter(({ sending, sends }) => sends > 0 && Option.isNone(sending)),
      Stream.map(({ sends }) => sends),
      Stream.changes,
    );
    /**
     * While live updates do not run and what is held is known to fall short: the agent works, whose reply nothing would tell
     * of, or the last load failed. The person may have been asked to check here whether a message was sent.
     */
    const unheardChanges = Stream.zipLatestWith(
      Stream.zipLatestWith(
        SubscriptionRef.changes(state),
        drafts.outgoing(place, id),
        (held, outgoing) => hasWork(held, outgoing) || Option.exists(held.failure, canTryAgain),
      ),
      connection.changes,
      (isBehind, now) => isBehind && !Option.exists(now, ({ state }) => state === 'running'),
    ).pipe(
      Stream.changes,
      Stream.switchMap((holds) =>
        holds ? Stream.drop(Stream.tick(loadPolicy.unheardSpacing), 1) : Stream.empty,
      ),
    );

    const askNow = yield* keepLoaded({
      place: placeKey(place),
      list: list.view,
      held: state,
      isMissing: ({ isCurrent }) => !isCurrent,
      events: Stream.mergeAll(
        [
          Stream.map(Stream.filter(live.events(...chatKinds), isAbout(id)), () => undefined),
          Stream.map(sendsEnded, () => undefined),
          unheardChanges,
          // However short the time away was: a load that ran then may have failed, as Android can keep an app in the
          // background from the network, and a live connection that held tells of nothing again.
          returnsAfter(signals.appPhases, Duration.zero),
        ],
        { concurrency: 'unbounded' },
      ),
      read: Effect.gen(function* () {
        const { part, work, delivered } = yield* readBetweenSends.pipe(
          Effect.tapError(loseIfRefused),
        );
        const loadedAt = yield* Clock.currentTimeMillis;
        // In one step with what is held then: earlier messages may have come while this was read.
        yield* change(({ transcript, earlier }) => ({
          transcript: Option.some(withNewest(transcript, part, loadedAt)),
          isCurrent: true,
          isWorking: work.task_id !== undefined,
          // What kept them from loading may be over.
          earlier: { ...earlier, failure: Option.none(), heldUntil: Option.none() },
        }));
        // The history now stands for them, but for one that waits its turn, which the server leaves out until then.
        const waiting = new Set((work.queued_tasks ?? []).map(({ message_id }) => message_id));
        const settled = delivered.filter((message) => !waiting.has(message.id));
        yield* drafts.settle(
          place,
          id,
          settled.map((message) => message.id),
        );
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
