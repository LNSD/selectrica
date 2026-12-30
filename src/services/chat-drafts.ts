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
import { type ChatId, sendChatMessage } from '../client/chats';
import { type Failure, failureOf, mayHaveHappened } from '../client/failure';
import type { ClientServices } from '../client/services';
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

/** What the person has written in one conversation and the server's history does not show yet. */
export interface Outgoing {
  /** The one message on its way. */
  readonly sending: Option.Option<KeptMessage>;
  /** Those the server took, until its history has been read since. */
  readonly delivered: ReadonlyArray<KeptMessage>;
  /** How many sends were started, which tells a history read across one from one that was not. */
  readonly sends: number;
}

/** The message field of one conversation. */
export interface Draft {
  readonly text: string;
  readonly notSent: Option.Option<NotSent>;
}

interface Written {
  readonly draft: Draft;
  readonly outgoing: Outgoing;
}

const nothing: Written = {
  draft: { text: '', notSent: Option.none() },
  outgoing: { sending: Option.none(), delivered: [], sends: 0 },
};

interface Held {
  /** Whose words these are; none while no account is shown. */
  readonly account: string | undefined;
  readonly written: ReadonlyMap<string, Written>;
}

/**
 * What the person writes to agents, by conversation, in memory alone: it goes with the app, and when another account or
 * none is shown.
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
  }
>()('chats/ChatDrafts') {}

const isBlank = (text: string) => text.trim() === '';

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
          const { text } = now.draft;
          return {
            outgoing,
            draft: {
              text: isBlank(text) ? message.text : `${message.text}\n${text}`,
              notSent: Option.fromUndefinedOr(notSent),
            },
          };
        });
        return notSent === undefined ? { status: 'taken' } : { status: 'not-sent', notSent };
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
                  draft: { text, notSent: text === '' ? Option.none() : now.draft.notSent },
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
                  draft: nothing.draft,
                  outgoing: {
                    ...now.outgoing,
                    sending: Option.some({
                      id: submission,
                      from: 'person',
                      isWakeup: false,
                      failure: undefined,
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
    });
  }),
);
