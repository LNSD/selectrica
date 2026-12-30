import { Context, Effect, Exit, Layer, Option, Schedule, Stream, SubscriptionRef } from 'effect';
import type { AgentId } from '../client/agents';
import { type ChatId, createChat, deleteChat } from '../client/chats';
import { failureOf, mayHaveHappened } from '../client/failure';
import type { ClientServices } from '../client/services';
import { ChatDrafts, type Draft } from './chat-drafts';
import { accountKey } from './chat-transcripts';
import { ChatList } from './chats';
import { WorkspaceChoice } from './workspace';
import { type PlaceId, placeKey } from './workspace-list';

/** A conversation the person is about to start in one workspace. */
export interface Unstarted extends Pick<Draft, 'text' | 'notSent'> {
  /** The agent they chose; undefined until they do. */
  readonly agent: AgentId | undefined;
  /** Whether the conversation is being made, or its first message sent. */
  readonly isStarting: boolean;
  /** The last one started from here, which the screen that asked for it then opens. */
  readonly started: ChatId | undefined;
}

const nothing: Unstarted = {
  agent: undefined,
  text: '',
  notSent: Option.none(),
  isStarting: false,
  started: undefined,
};

interface Held {
  /** Whose words these are; none while no account is shown. */
  readonly account: string | undefined;
  /** Another each time the account changes, so what was started before that ends in nothing here. */
  readonly visit: number;
  readonly unstarted: ReadonlyMap<string, Unstarted>;
}

interface Changed {
  readonly visit: number;
  readonly after: Unstarted;
}

/**
 * Starts conversations. What the person writes for one is held as their other unsent words are (`ChatDrafts`), by
 * workspace, in memory alone.
 */
export class NewChat extends Context.Service<
  NewChat,
  {
    readonly view: (place: PlaceId) => Stream.Stream<Unstarted>;
    readonly choose: (place: PlaceId, agent: AgentId) => Effect.Effect<void>;
    /** Changes the text. It does nothing while a conversation is being started with it. */
    readonly write: (place: PlaceId, text: string) => Effect.Effect<void>;
    /**
     * Makes one conversation with `agent` and sends it the text. It does nothing while another is being started or with
     * nothing written, and it goes on when the caller leaves. Nothing is ever sent again but by the person.
     *
     * A conversation whose first message the server refused is deleted again, and the text stays here with the reason. When
     * the message may have been taken, or the deletion failed, the conversation counts as started: it holds the text in
     * its own field, so sending that again makes no second one.
     */
    readonly start: (place: PlaceId, agent: AgentId) => Effect.Effect<void>;
  }
>()('chats/NewChat') {}

export const layer = Layer.effect(
  NewChat,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const drafts = yield* ChatDrafts;
    const list = yield* ChatList;
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;
    const state = yield* SubscriptionRef.make<Held>({
      account: undefined,
      visit: 0,
      unstarted: new Map(),
    });
    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) => {
        const account = view.status === 'ready' ? accountKey(view.owner) : undefined;
        return SubscriptionRef.update(state, (now) =>
          now.account === account
            ? now
            : { account, visit: now.visit + 1, unstarted: new Map<string, Unstarted>() },
        );
      }),
    );

    const unstartedIn = (held: Held, place: PlaceId) =>
      held.unstarted.get(placeKey(place)) ?? nothing;
    /**
     * Changes one workspace's while its account is the one shown, on the same `visit` if given. It gives what it is after,
     * with the visit, or none when nothing changed.
     */
    const change = (place: PlaceId, by: (now: Unstarted) => Unstarted, visit?: number) =>
      SubscriptionRef.modify(state, (held): [Option.Option<Changed>, Held] => {
        const isShown =
          held.account === accountKey(place.owner) && (visit === undefined || visit === held.visit);
        const before = unstartedIn(held, place);
        const after = isShown ? by(before) : before;
        return after === before
          ? [Option.none(), held]
          : [
              Option.some({ visit: held.visit, after }),
              { ...held, unstarted: new Map(held.unstarted).set(placeKey(place), after) },
            ];
      });

    /** Whether a conversation nothing was taken into is gone again. Deleting it twice does no harm. */
    const isDeleted = (place: PlaceId, id: ChatId) =>
      deleteChat(place.workspace, id).pipe(
        Effect.catch((error) =>
          error.failure.kind === 'not-found' ? Effect.void : Effect.fail(error),
        ),
        Effect.retry({
          schedule: Schedule.spaced('1 second'),
          times: 2,
          while: ({ failure }) => mayHaveHappened(failure),
        }),
        Effect.as(true),
        Effect.catch((error) =>
          Effect.as(Effect.logWarning('empty conversation not deleted', error), false),
        ),
      );

    const attempt = (place: PlaceId, agent: AgentId, text: string, visit: number) =>
      Effect.gen(function* () {
        const end = (by: (now: Unstarted) => Unstarted) =>
          change(place, (now) => ({ ...by(now), isStarting: false }), visit);
        // An end that is no reply, as when the server is changed, is one that does not say.
        const made = yield* Effect.exit(createChat(place.workspace, agent));
        if (Exit.isFailure(made)) {
          const failure = failureOf(made.cause);
          const mayBeSent = mayHaveHappened(failure);
          yield* end((now) => ({ ...now, notSent: Option.some({ failure, mayBeSent }) }));
          // For the person to find it in the list, if it was made.
          if (mayBeSent) yield* list.refresh;
          return;
        }
        const chat = made.value;
        yield* drafts.write(place, chat.id, text);
        const sent = yield* drafts.send(place, chat.id);
        // The account left: what is asked now would go out as the next one.
        if (sent.status === 'nothing' || (yield* SubscriptionRef.get(state)).visit !== visit)
          return;
        const isRefused = sent.status === 'not-sent' && !sent.notSent.mayBeSent;
        if (isRefused && (yield* isDeleted(place, chat.id))) {
          yield* drafts.write(place, chat.id, '');
          yield* end((now) => ({ ...now, notSent: Option.some(sent.notSent) }));
          return;
        }
        yield* list.add(place, chat);
        yield* end(() => ({ ...nothing, started: chat.id }));
      }).pipe(Effect.provide(client));

    return NewChat.of({
      view: (place) =>
        SubscriptionRef.changes(state).pipe(
          Stream.map((held) => unstartedIn(held, place)),
          Stream.changesWith((a, b) => a === b),
        ),
      choose: (place, agent) =>
        Effect.asVoid(
          change(place, (now) =>
            now.isStarting
              ? now
              : // Why another agent was refused says nothing of this one. That one may have been started still counts.
                {
                  ...now,
                  agent,
                  notSent: Option.filter(now.notSent, ({ mayBeSent }) => mayBeSent),
                },
          ),
        ),
      write: (place, text) =>
        Effect.asVoid(
          change(place, (now) =>
            now.isStarting || now.text === text
              ? now
              : // What the warning is about is gone once the field is emptied.
                { ...now, text, notSent: text === '' ? Option.none() : now.notSent },
          ),
        ),
      start: (place, agent) =>
        Effect.gen(function* () {
          // In one step, so that a second tap finds the first one under way.
          const started = yield* change(place, (now) =>
            now.isStarting || now.text.trim() === ''
              ? now
              : { ...now, agent, isStarting: true, notSent: Option.none() },
          );
          if (Option.isSome(started)) {
            const { visit, after } = started.value;
            yield* Effect.forkIn(
              Effect.interruptible(attempt(place, agent, after.text, visit)),
              scope,
            );
          }
        }).pipe(Effect.uninterruptible),
    });
  }),
);
