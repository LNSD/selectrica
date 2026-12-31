import { Context, Effect, Equal, Layer, Schedule, Schema, Stream, SubscriptionRef } from 'effect';
import { AgentId } from '../client/agents';
import { type ChatId, createChat, deleteChat } from '../client/chats';
import { ClientFailure, isUnsettled, mayHaveHappened } from '../client/failure';
import { makeAction, type Standing } from './action';
import { type ActionAt, ActionNotices, actionKey } from './action-notices';
import { ChatDrafts } from './chat-drafts';
import { accountKey } from './chat-transcripts';
import { ChatList } from './chats';
import { Environments } from './environment/environments';
import { unsentOf, unsentStore } from './unsent';
import { WorkspaceChoice } from './workspace';
import { type PlaceId, placeKey } from './workspace-list';

/** What a conversation is started with. */
const Beginning = Schema.Struct({
  /** The agent the person chose; absent until they do. */
  agent: Schema.optionalKey(AgentId),
  text: Schema.String,
});
type Beginning = typeof Beginning.Type;
const StoredBeginnings = unsentOf(Beginning);

/** A conversation the person is about to start in one workspace. */
export interface Unstarted extends Beginning {
  /** How the last start stands. It runs until the conversation is made and its first message sent. */
  readonly standing: Standing<Beginning>;
  /** The last one started from here, which the screen that asked for it then opens. */
  readonly started: ChatId | undefined;
  /** Whether it can be seen and changed, as `ActionView` has it. */
  readonly isAvailable: boolean;
}

/** What starting a conversation is called where its failure is told. */
export const startName = 'Start a chat';
/** One is started at a time in a workspace. */
export const startTarget = 'new';

interface Held {
  /** Whose conversations these are; none while no account is shown. */
  readonly account: string | undefined;
  /** Another each time the account changes, so what was started before that ends in nothing here. */
  readonly visit: number;
  /** The last one started, by workspace. */
  readonly started: ReadonlyMap<string, ChatId>;
}

/**
 * Starts conversations. What the person writes for one is held as their other unsent words are (`ChatDrafts`), by
 * workspace, and kept on the phone by the same rules.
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
     *
     * The server recognises no repeat of making one. So when one may have been made, the person must first look for it,
     * which the standing says, and `startChecked` then starts another.
     */
    readonly start: (place: PlaceId, agent: AgentId) => Effect.Effect<void>;
    readonly startChecked: (place: PlaceId, agent: AgentId) => Effect.Effect<void>;
    /** The person found the conversation that may have been made. */
    readonly confirm: (place: PlaceId) => Effect.Effect<void>;
    /** Takes `confirm` back, until something else is written or another agent is chosen. */
    readonly undoConfirm: (place: PlaceId) => Effect.Effect<void>;
  }
>()('chats/NewChat') {}

const at = (place: PlaceId): ActionAt => ({ place, target: startTarget });

export const layer = Layer.effect(
  NewChat,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const drafts = yield* ChatDrafts;
    const list = yield* ChatList;
    const notices = yield* ActionNotices;
    const environments = yield* Environments;
    const scope = yield* Effect.scope;
    const state = yield* SubscriptionRef.make<Held>({
      account: undefined,
      visit: 0,
      started: new Map(),
    });
    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) => {
        const account = view.status === 'ready' ? accountKey(view.owner) : undefined;
        return SubscriptionRef.update(state, (now) =>
          now.account === account
            ? now
            : { account, visit: now.visit + 1, started: new Map<string, ChatId>() },
        );
      }),
    );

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

    const startChat = yield* makeAction<Beginning>({
      name: startName,
      past: 'started',
      initial: { text: '' },
      stored: unsentStore(environments, 'unsent-new-chat', StoredBeginnings),
      isReady: ({ agent, text }) => agent !== undefined && text.trim() !== '',
      isSame: (a, b) => a.agent === b.agent && a.text === b.text,
      repeats: 'make-another',
      send: ({ place }, { agent, text }) =>
        Effect.gen(function* () {
          if (agent === undefined)
            return yield* Effect.die('isReady lets no start without an agent');
          const { visit } = yield* SubscriptionRef.get(state);
          const chat = yield* createChat(place.workspace, agent).pipe(
            Effect.tapError((error) =>
              // For the person to find it in the list, if it was made.
              isUnsettled(error) ? Effect.forkIn(list.refresh, scope) : Effect.void,
            ),
          );
          const sent = yield* drafts.sendFirst(place, chat.id, text);
          // The account left: what is asked now would go out as the next one.
          if ((yield* SubscriptionRef.get(state)).visit !== visit) return;
          if (sent.is === 'refused' && (yield* isDeleted(place, chat.id))) {
            yield* drafts.write(place, chat.id, '');
            return yield* new ClientFailure({ failure: sent.failure });
          }
          yield* list.add(place, chat);
          yield* SubscriptionRef.update(state, (now) =>
            now.visit === visit
              ? { ...now, started: new Map(now.started).set(placeKey(place), chat.id) }
              : now,
          );
          // The sheet, while in front, gives way to the conversation, which shows how its message stands.
          if (sent.is !== 'saved' && !(yield* notices.isShown(actionKey(startName, at(place)))))
            yield* drafts.tell(place, chat.id);
        }),
    });

    /** Changes the agent, unless a conversation is being started. */
    const setAgent = (place: PlaceId, agent: AgentId) =>
      startChat.edit(at(place), ({ input, standing, isAvailable }) =>
        !isAvailable || standing.is === 'running' || input.agent === agent
          ? input
          : { ...input, agent },
      );
    const startWith =
      (go: (at: ActionAt) => Effect.Effect<void>) => (place: PlaceId, agent: AgentId) =>
        Effect.andThen(setAgent(place, agent), go(at(place)));

    return NewChat.of({
      view: (place) =>
        Stream.merge(startChat.view(at(place)), SubscriptionRef.changes(state)).pipe(
          Stream.mapEffect(() =>
            Effect.gen(function* () {
              const { input, standing, isAvailable } = yield* startChat.now(at(place));
              const { started } = yield* SubscriptionRef.get(state);
              return { ...input, standing, isAvailable, started: started.get(placeKey(place)) };
            }),
          ),
          Stream.changesWith((a, b) => Equal.equals(a, b)),
        ),
      choose: (place, agent) =>
        Effect.gen(function* () {
          const { input } = yield* startChat.now(at(place));
          yield* setAgent(place, agent);
          // Why another agent was refused says nothing of this one.
          if (input.agent !== agent) yield* startChat.dropRefusal(at(place));
        }),
      write: (place, text) =>
        startChat.edit(at(place), ({ input, standing, isAvailable }) =>
          !isAvailable || standing.is === 'running' || input.text === text
            ? input
            : { ...input, text },
        ),
      start: startWith(startChat.start),
      startChecked: startWith(startChat.startChecked),
      confirm: (place) => startChat.settle(at(place)),
      undoConfirm: (place) => startChat.undo(at(place)),
    });
  }),
);
