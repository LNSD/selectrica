import {
  Clock,
  Context,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type ChatId, sendChatMessage, stopChatWork } from '../client/chats';
import { type Failure, failureOf, mayHaveHappened } from '../client/failure';
import type { ClientServices } from '../client/services';
import type { TaskId } from '../client/tasks';
import { randomUuid } from '../client/transport';
import { timeOf } from './autopilots';
import { accountKey, type KeptMessage } from './chat-transcripts';
import { WorkspaceChoice } from './workspace';
import { type PlaceId, placeKey } from './workspace-list';

/** Why a message is back in its field. */
export interface NotSent {
  readonly failure: Failure;
  /** Whether the server may have taken it all the same. */
  readonly mayBeSent: boolean;
}

/**
 * How one send ended. `nothing` is that none was started: the field was blank, a message was on its way or the account had
 * left.
 */
export type SendEnd =
  | { readonly status: 'nothing' }
  | { readonly status: 'taken' }
  | { readonly status: 'not-sent'; readonly notSent: NotSent };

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
 * there with none, and `gone` when the server has it no more.
 */
export type Standing = 'answered' | 'open' | 'gone';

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
  /** Those the server took, until its history has been read since. */
  readonly delivered: ReadonlyArray<KeptMessage>;
  /** How many sends were started, which tells a history read across one from one that was not. */
  readonly sends: number;
  readonly stop: Option.Option<Stop>;
  /** How many requests to stop have ended, however they did. */
  readonly stopsEnded: number;
  /** The messages a stop has put back in the field, by ID: none is put there twice, nor shown in the conversation too. */
  readonly returned: ReadonlySet<string>;
}

/** The message field of one conversation. */
export interface Draft {
  readonly text: string;
  readonly notSent: Option.Option<NotSent>;
  /** Whether it holds a message that came back as its reply was stopped. */
  readonly isReturned: boolean;
}

interface Written {
  readonly draft: Draft;
  readonly outgoing: Outgoing;
  /**
   * The messages of stops whose work has ended that had no reply then. The server ends the work before it deletes the
   * message, so a history read in between still has it.
   */
  readonly unanswered: ReadonlyArray<KeptMessage>;
}

const nothing: Written = {
  draft: { text: '', notSent: Option.none(), isReturned: false },
  outgoing: {
    sending: Option.none(),
    delivered: [],
    sends: 0,
    stop: Option.none(),
    stopsEnded: 0,
    returned: new Set(),
  },
  unanswered: [],
};

interface Held {
  /** Whose words these are; none while no account is shown. */
  readonly account: string | undefined;
  readonly written: ReadonlyMap<string, Written>;
}

/**
 * What the person writes to agents and the replies they stop, by conversation, in memory alone: it goes with the app, and
 * when another account or none is shown.
 */
export class ChatDrafts extends Context.Service<
  ChatDrafts,
  {
    readonly draft: (place: PlaceId, id: ChatId) => Stream.Stream<Draft>;
    readonly outgoing: (place: PlaceId, id: ChatId) => Stream.Stream<Outgoing>;
    readonly write: (place: PlaceId, id: ChatId, text: string) => Effect.Effect<void>;
    /**
     * Sends what the field holds, once, and empties it. It does nothing while a message is on its way or with nothing
     * written. The send goes on when the caller leaves, and the result is how it ended. A message that was not taken, or
     * may not have been, goes back into the field, before what was typed since, and is never sent again but by the person.
     */
    readonly send: (place: PlaceId, id: ChatId) => Effect.Effect<SendEnd>;
    /** The history read since has what became of these delivered messages, by ID. */
    readonly settle: (
      place: PlaceId,
      id: ChatId,
      messages: ReadonlyArray<string>,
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
  }
>()('chats/ChatDrafts') {}

const isBlank = (text: string) => text.trim() === '';
/** Puts texts in a field before what is written there. */
const inFront = (texts: ReadonlyArray<string>, text: string) =>
  [...texts, ...(isBlank(text) ? [] : [text])].join('\n');

/** Puts messages back in the field, but those that are blank or were put there already. */
const giveBack = (
  now: Written,
  messages: ReadonlyArray<Pick<KeptMessage, 'id' | 'text'>>,
): Written => {
  const { returned } = now.outgoing;
  const back = messages.filter(({ id, text }) => !returned.has(id) && !isBlank(text));
  if (back.length === 0) return now;
  const texts = back.map(({ text }) => text);
  return {
    ...now,
    draft: { ...now.draft, text: inFront(texts, now.draft.text), isReturned: true },
    outgoing: {
      ...now.outgoing,
      returned: new Set([...returned, ...back.map(({ id }) => id)]),
    },
  };
};

export const layer = Layer.effect(
  ChatDrafts,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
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
    /** Changes one conversation's, unless its account is no longer the one shown, and gives what it is after, if changed. */
    const change = (place: PlaceId, id: ChatId, by: (now: Written) => Written) =>
      SubscriptionRef.modify(state, (held) => {
        const before = writtenIn(held, place, id);
        const after = held.account === accountKey(place.owner) ? by(before) : before;
        const next =
          after === before
            ? held
            : { ...held, written: new Map(held.written).set(keyOf(place, id), after) };
        return [after === before ? Option.none<Written>() : Option.some(after), next];
      });
    const watch = <A>(place: PlaceId, id: ChatId, part: (written: Written) => A) =>
      SubscriptionRef.changes(state).pipe(
        Stream.map((held) => part(writtenIn(held, place, id))),
        Stream.changesWith((a, b) => a === b),
      );

    /** Sends the one message and gives how it ended, which its conversation shows unless its account left meanwhile. */
    const attempt = (place: PlaceId, id: ChatId, message: KeptMessage) =>
      Effect.gen(function* (): Effect.fn.Return<SendEnd, never, ClientServices> {
        // An end that is no reply, as when the server is changed, is one that does not say.
        const end = yield* Effect.exit(
          sendChatMessage(place.workspace, id, { content: message.text, submission: message.id }),
        );
        const failure = Exit.isSuccess(end) ? undefined : failureOf(end.cause);
        const notSent = failure && { failure, mayBeSent: mayHaveHappened(failure) };
        yield* change(place, id, (now) => {
          // The account may have left and come back.
          if (!Option.exists(now.outgoing.sending, (its) => its.id === message.id)) return now;
          const outgoing = { ...now.outgoing, sending: Option.none() };
          if (Exit.isSuccess(end)) {
            const { message_id, message_created_at } = end.value;
            const at = timeOf(message_created_at) ?? message.at;
            const taken = { ...message, id: message_id, at };
            return { ...now, outgoing: { ...outgoing, delivered: [...outgoing.delivered, taken] } };
          }
          return {
            ...now,
            outgoing,
            draft: {
              ...now.draft,
              text: inFront([message.text], now.draft.text),
              notSent: Option.fromUndefinedOr(notSent),
            },
          };
        });
        return notSent === undefined ? { status: 'taken' } : { status: 'not-sent', notSent };
      }).pipe(Effect.provide(client));

    const attemptStop = (place: PlaceId, id: ChatId, task: TaskId) =>
      Effect.gen(function* () {
        const end = yield* Effect.exit(stopChatWork(place.workspace, task));
        const handed = Exit.isSuccess(end) ? end.value.cancelled_chat_message : undefined;
        yield* change(place, id, (now) => {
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
              stopsEnded: outgoing.stopsEnded + 1,
            },
          };
          return handed?.restore_to_input
            ? giveBack(ended, [{ id: handed.message_id, text: handed.content }])
            : ended;
        });
      }).pipe(Effect.provide(client));

    return ChatDrafts.of({
      draft: (place, id) => watch(place, id, ({ draft }) => draft),
      outgoing: (place, id) => watch(place, id, ({ outgoing }) => outgoing),
      write: (place, id, text) =>
        Effect.asVoid(
          change(place, id, (now) =>
            now.draft.text === text
              ? now
              : {
                  ...now,
                  // What the warning is about is gone once the field is emptied.
                  draft: {
                    text,
                    notSent: text === '' ? Option.none() : now.draft.notSent,
                    isReturned: text !== '' && now.draft.isReturned,
                  },
                },
          ),
        ),
      send: (place, id) =>
        Effect.gen(function* () {
          const submission = yield* randomUuid;
          const at = yield* Clock.currentTimeMillis;
          // In one step, so that a second tap finds the first one's message on its way.
          const started = yield* change(place, id, (now) =>
            isBlank(now.draft.text) || Option.isSome(now.outgoing.sending)
              ? now
              : {
                  ...now,
                  draft: nothing.draft,
                  outgoing: {
                    ...now.outgoing,
                    sending: Option.some({
                      id: submission,
                      from: 'person',
                      form: 'message',
                      failure: undefined,
                      stopped: undefined,
                      text: now.draft.text,
                      at,
                      files: 0,
                    }),
                    sends: now.outgoing.sends + 1,
                  },
                },
          );
          const message = Option.flatMap(started, ({ outgoing }) => outgoing.sending);
          return Option.isSome(message)
            ? yield* Effect.forkIn(Effect.interruptible(attempt(place, id, message.value)), scope)
            : undefined;
        }).pipe(
          Effect.uninterruptible,
          Effect.flatMap((sending) =>
            sending === undefined
              ? Effect.succeed<SendEnd>({ status: 'nothing' })
              : Fiber.join(sending),
          ),
        ),
      settle: (place, id, messages) =>
        messages.length === 0
          ? Effect.void
          : Effect.asVoid(
              change(place, id, (now) => ({
                ...now,
                outgoing: {
                  ...now.outgoing,
                  delivered: now.outgoing.delivered.filter((its) => !messages.includes(its.id)),
                },
              })),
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
          if (Option.isSome(started))
            yield* Effect.forkIn(Effect.interruptible(attemptStop(place, id, task)), scope);
        }).pipe(Effect.uninterruptible),
      endStop: (place, id, { task, standing }) =>
        Effect.asVoid(
          change(place, id, (now) => {
            const stop = Option.getOrUndefined(now.outgoing.stop);
            const hasEnded = stop !== undefined && stop.task !== task;
            if (!hasEnded && now.unanswered.length === 0) return now;
            const messages = [...now.unanswered, ...(hasEnded ? stop.answers : [])];
            const ended = {
              ...now,
              outgoing: { ...now.outgoing, stop: hasEnded ? Option.none() : now.outgoing.stop },
              unanswered: messages.filter((message) => standing(message) === 'open'),
            };
            return giveBack(
              ended,
              messages.filter((message) => standing(message) === 'gone'),
            );
          }),
        ),
    });
  }),
);
