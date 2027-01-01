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
import {
  type ChatId,
  type ChatMessage,
  type QueuedTurn,
  readChatMessages,
  readChatWork,
} from '../client/chats';
import type { ClientFailure } from '../client/failure';
import { LiveConnection } from '../client/live';
import { canTryAgain, heldAt } from '../client/retry';
import { DeviceSignals, returnsAfter } from '../client/signals';
import { readWrittenText } from '../client/task-messages';
import type { TaskId } from '../client/tasks';
import { isUnreadable } from '../client/tolerant';
import { timeOf } from './autopilots';
import { ChatDrafts, isTakingOut, type Outgoing, type Standing } from './chat-drafts';
import type { Works } from './chat-steps';
import {
  ChatTranscripts,
  type KeptMessage,
  type SentPart,
  type Transcript,
  withEarlier,
  withNewest,
  workToRead,
} from './chat-transcripts';
import { openWorks } from './chat-work';
import { ChatList, chatKinds, isGoneBy, quietChatTypes } from './chats';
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
    // What to write next comes after the reply it is of.
    const suggests = type === 'chat:quick_actions';
    // The turn of one that waited has come, or the reply can take a message from now on.
    const moves = type === 'task:dispatch' || type === 'task:running';
    const isQuiet = quietChatTypes.includes(type) && !startsWork && !suggests && !moves;
    if (isQuiet || listOnly.includes(type)) return false;
    return Option.match(decodeEvent(frame), {
      onNone: () => type.startsWith('chat:'),
      onSome: ({ payload }) => payload.chat_session_id === id,
    });
  };

/** When the first message of a part was written. */
const oldestOf = ({ items }: SentPart) => {
  const first = items.find((item): item is ChatMessage => !isUnreadable(item));
  return timeOf(first?.created_at);
};

/** The person's messages the agent answers now: those after its last reply. */
export const answeredNow = (messages: ReadonlyArray<KeptMessage>) =>
  messages
    .slice(messages.findLastIndex(({ from }) => from === 'agent') + 1)
    .filter(({ from }) => from === 'person');

/**
 * Tells how a message stands on the server, from the newest part of the history and the IDs of those that wait. One
 * written before that part says nothing by not being in it, and what follows it there stands for its reply.
 */
export const standingIn = (part: SentPart, waiting: ReadonlySet<string>) => {
  const sent = part.items.filter((item): item is ChatMessage => !isUnreadable(item));
  const lastReply = sent.findLastIndex(({ role }) => role === 'assistant');
  const oldest = Option.flatMap(part.next, () => Option.fromUndefinedOr(oldestOf(part)));
  return ({ id, at }: Pick<KeptMessage, 'id' | 'at'>): Standing => {
    const place = sent.findIndex((item) => item.id === id);
    if (place !== -1) return place < lastReply ? 'answered' : 'open';
    if (waiting.has(id)) return 'waiting';
    return Option.exists(oldest, (from) => at === undefined || at < from) ? 'answered' : 'gone';
  };
};

/** The part before the messages held: whether it loads, how its load failed, and the time a tap was held back until. */
type Earlier = PageLoad;
const noEarlier: Earlier = { loading: false, failure: Option.none(), heldUntil: Option.none() };

/** The work an agent has now, and when it was asked for. */
export interface WorkNow {
  readonly task: TaskId;
  readonly since: number | undefined;
  /** Whether the reply takes a message into itself. */
  readonly canSteer: boolean;
}

interface Held extends PageLoad {
  readonly transcript: Option.Option<Transcript>;
  /** Whether the newest messages loaded since the page opened, so they are not only what was held before. */
  readonly isCurrent: boolean;
  /** What the agent had to do here when they loaded. */
  readonly working: Option.Option<WorkNow>;
  /** Whether the server takes a message while the agent works. */
  readonly takesMore: boolean;
  readonly earlier: Earlier;
}

/**
 * Whether the agent has something to do in a conversation. A message the server took is work too: the load after it may not
 * have ended, or have failed, and so not have told of the work.
 */
export const hasWork = (
  { working }: Pick<Held, 'working'>,
  { delivered, waiting }: Pick<Outgoing, 'delivered' | 'waiting'>,
) => Option.isSome(working) || delivered.length > 0 || waiting.length > 0;

/**
 * What sending does now: a message starts a reply, goes into the one that runs, or waits for it to end. None is sent during a
 * reply to a server that takes none then. A message waits also while another does, which it must not overtake.
 */
export type SendsTo = 'start' | 'steer' | 'queue' | 'nowhere';
export const sendsTo = (
  held: Pick<Held, 'working' | 'takesMore'>,
  outgoing: Pick<Outgoing, 'delivered' | 'waiting'>,
): SendsTo => {
  if (!hasWork(held, outgoing)) return 'start';
  if (!held.takesMore) return 'nowhere';
  const canSteer = Option.exists(held.working, (now) => now.canSteer);
  return canSteer && outgoing.waiting.length === 0 ? 'steer' : 'queue';
};

const noneYet: Pick<Outgoing, 'delivered' | 'waiting' | 'takeOuts'> = {
  delivered: [],
  waiting: [],
  takeOuts: new Map(),
};

/** An open conversation. */
export interface OpenChat extends Held {
  /** What the agent did for each reply whose steps were asked for or told of. */
  readonly works: Works;
  /** The server no longer has the conversation, or no longer lets this person read it, so nothing of it is held. */
  readonly isGone: boolean;
  readonly tryAgain: () => void;
  /** Loads the messages before those held. It does nothing while it runs, or with none before them. */
  readonly showEarlier: () => void;
  /** Loads what the agent did for a reply that is over. It does nothing once that is held whole. */
  readonly showSteps: (task: TaskId) => void;
  /** The person has reached every reply up to the message `newest`, so the conversation is read if that is the last one. */
  readonly seen: (newest: string) => void;
  /** Stops the work the agent has now, once, and none that waits after it. */
  readonly stop: () => void;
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
      working: Option.none(),
      takesMore: false,
      earlier: noEarlier,
    });
    const { works, ask, forget } = yield* openWorks(
      place.workspace,
      Effect.map(SubscriptionRef.get(state), ({ working }) =>
        Option.map(working, ({ task }) => task),
      ),
    );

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
            working: Option.none(),
            earlier: noEarlier,
          })).pipe(
            Effect.andThen(forget),
            // A refusal of another kind can be of the whole account, whose data stays (adr-014 decision 12).
            Effect.andThen(
              failure.kind === 'not-found'
                ? // The list may not load again, and would go on showing it.
                  Effect.andThen(drafts.removeStored(place, id), list.drop(place, id))
                : Effect.void,
            ),
          )
        : Effect.void;

    /** The newest messages, what the agent does, and the messages the server had taken before both were read. */
    const readNewest = Effect.gen(function* () {
      // Before the rest: the history says nothing of a message the server takes while it is read.
      const outgoing = yield* Stream.runHead(drafts.outgoing(place, id));
      // The work first: the server saves a reply and ends its work in one step, so the messages read after work that
      // ended have its reply. Read together, they could miss it, and nothing would ask again.
      const work = yield* readChatWork(place.workspace, id);
      const part = yield* readChatMessages(place.workspace, id, Option.none());
      const { delivered, waiting, takeOuts } = Option.getOrElse(outgoing, () => noneYet);
      const known = new Set([...delivered, ...waiting].map((message) => message.id));
      return { part, work, known, takeOuts };
    });
    /** A send, a stop or a taking out that ended, however it did: the history then says what the server has. */
    const sendsEnded = drafts.outgoing(place, id).pipe(
      Stream.filter(({ sending, sends }) => sends > 0 && Option.isNone(sending)),
      Stream.map(({ sends }) => sends),
      Stream.changes,
    );
    const requestsEnded = drafts.outgoing(place, id).pipe(
      Stream.map(({ requestsEnded }) => requestsEnded),
      Stream.filter((ended) => ended > 0),
      Stream.changes,
    );

    const written = new Map<TaskId, string>();
    /** What the agent had written in the stopped replies of a part. One that does not load in time is left out. */
    const readWritten = ({ items }: SentPart) => {
      const works = items.flatMap((item): ReadonlyArray<TaskId> => {
        const work = isUnreadable(item) ? undefined : workToRead(item);
        // The end of the last one can still be on its way from the agent's computer.
        const isKnown = work !== undefined && written.has(work) && item !== items.at(-1);
        return work === undefined || isKnown ? [] : [work];
      });
      return Effect.forEach(
        works,
        (work) =>
          readWrittenText(place.workspace, work).pipe(
            Effect.timeoutOption(loadPolicy.stoppedLimit),
            Effect.map(Option.map((text) => written.set(work, text))),
            Effect.ignore,
          ),
        { concurrency: 4, discard: true },
      ).pipe(Effect.as(written));
    };
    /**
     * While live updates do not run and what is held is known to fall short: the agent works or is sent a message, whose
     * reply nothing would tell of, or the last load failed. The person may have been asked to check here whether a message
     * was sent.
     */
    const unheardChanges = Stream.zipLatestWith(
      Stream.zipLatestWith(
        SubscriptionRef.changes(state),
        drafts.outgoing(place, id),
        (held, outgoing) =>
          hasWork(held, outgoing) ||
          Option.isSome(outgoing.sending) ||
          [...outgoing.takeOuts.values()].some(isTakingOut) ||
          Option.exists(held.failure, canTryAgain),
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
          Stream.map(requestsEnded, () => undefined),
          unheardChanges,
          // However short the time away was: a load that ran then may have failed, as Android can keep an app in the
          // background from the network, and a live connection that held tells of nothing again.
          returnsAfter(signals.appPhases, Duration.zero),
        ],
        { concurrency: 'unbounded' },
      ),
      read: Effect.gen(function* () {
        const { part, work, known, takeOuts } = yield* readNewest.pipe(
          Effect.tapError(loseIfRefused),
        );
        const texts = yield* readWritten(part);
        const loadedAt = yield* Clock.currentTimeMillis;
        // The work is read first, so its reply can be among the messages read after it: it is over then.
        const isOver = (task: TaskId) =>
          part.items.some(
            (entry) => !isUnreadable(entry) && entry.role === 'assistant' && entry.task_id === task,
          );
        const working = Option.map(
          Option.filter(Option.fromNullishOr(work.task_id), (task) => !isOver(task)),
          (task): WorkNow => ({
            task,
            since: timeOf(work.created_at),
            canSteer: work.can_supplement === true,
          }),
        );
        // In one step with what is held then: earlier messages may have come while this was read.
        yield* change(({ transcript, earlier }) => ({
          transcript: Option.some(withNewest(transcript, part, loadedAt, texts)),
          isCurrent: true,
          working,
          takesMore: work.supports_queue === true,
          // What kept them from loading may be over.
          earlier: { ...earlier, failure: Option.none(), heldUntil: Option.none() },
        }));
        if (Option.isSome(working)) ask({ task: working.value.task, isOver: false });
        const turns = (work.queued_tasks ?? []).filter(
          (turn): turn is QueuedTurn => !isUnreadable(turn),
        );
        const standing = standingIn(part, new Set(turns.flatMap((turn) => turn.message_id ?? [])));
        // The history and those that wait now stand for them.
        yield* drafts.settle(place, id, { known, turns });
        yield* drafts.endStop(place, id, {
          task: Option.getOrUndefined(working)?.task,
          standing,
        });
        yield* drafts.endTakeOuts(place, id, { asked: takeOuts, standing });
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
      const texts = yield* readWritten(read.success);
      yield* change((now) => ({
        transcript: Option.map(now.transcript, (its) =>
          withEarlier(its, from.value, read.success, texts),
        ),
        earlier: noEarlier,
      }));
    });

    // The newest message the server was told is read. One that failed is told again after the next load.
    let told: string | undefined;
    const tellRead = (reached: string) =>
      Effect.gen(function* () {
        const { transcript, isCurrent } = yield* SubscriptionRef.get(state);
        const newest = Option.getOrUndefined(transcript)?.messages.at(-1)?.id;
        // One that came since may not have been reached, and the server marks all there are.
        if (!isCurrent || newest !== reached || newest === told) return;
        if (yield* list.markRead(place, id)) told = newest;
      });

    const stopWork = Effect.gen(function* () {
      const { working, transcript } = yield* SubscriptionRef.get(state);
      if (Option.isNone(working)) return;
      const { task } = working.value;
      const outgoing = yield* Stream.runHead(drafts.outgoing(place, id));
      const messages = [
        ...Option.match(transcript, { onNone: () => [], onSome: (its) => its.messages }),
        ...Option.match(outgoing, { onNone: () => [], onSome: (its) => its.delivered }),
      ];
      yield* drafts.stop(place, id, { task, answers: answeredNow(messages) });
    });

    // Each holds one waiting tap at most, and what one starts runs apart from the other's.
    const starter = <A = void>(
      run: (given: A) => Effect.Effect<void, never, Effect.Services<typeof loadEarlier>>,
    ) =>
      Effect.gen(function* () {
        const taps = yield* Queue.sliding<A>(1);
        yield* Effect.forkScoped(Effect.forever(Effect.flatMap(Queue.take(taps), run)));
        return (given: A) => {
          Queue.offerUnsafe(taps, given);
        };
      });
    const tryAgain = yield* starter(() => askNow);
    const seen = yield* starter(tellRead);
    const showEarlier = yield* starter(() => loadEarlier);
    const stop = yield* starter(() => stopWork);
    const showSteps = (task: TaskId) => ask({ task, isOver: true });
    return Stream.zipLatestWith(
      SubscriptionRef.changes(state),
      works,
      (held, works): OpenChat => ({
        ...held,
        works,
        isGone: Option.exists(held.failure, isGoneBy),
        tryAgain,
        showEarlier,
        showSteps,
        seen,
        stop,
      }),
    );
  });
