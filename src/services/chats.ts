import { Context, Effect, Fiber, Layer, Ref } from 'effect';
import type { AgentId } from '../client/agents';
import { type Chat, type ChatId, markChatRead, readChats } from '../client/chats';
import type { Failure } from '../client/failure';
import type { ClientServices } from '../client/services';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { timeOf } from './autopilots';
import { makeWorkspaceList, type PlaceId, placeKey, type WorkspaceList } from './workspace-list';

/** A conversation as the list shows it. Nothing of it is stored on the phone. */
export interface KeptChat {
  readonly id: ChatId;
  /** Empty when the server gave none. */
  readonly title: string;
  readonly agent: AgentId | undefined;
  /** When its last message was written, or it last changed when it has none. */
  readonly activeAt: number | undefined;
  /** How many replies the person has not read. */
  readonly unread: number;
}

/** The person's conversations in one workspace, the last active first, and when they loaded. */
export interface ChatCopy {
  readonly chats: ReadonlyArray<KeptChat>;
  readonly unreadable: number;
  readonly loadedAt: number;
}

const keep = (chat: Chat): KeptChat => ({
  id: chat.id,
  title: chat.title?.trim() ?? '',
  agent: chat.agent_id || undefined,
  activeAt: timeOf(chat.last_message?.created_at) ?? timeOf(chat.updated_at),
  unread: Math.max(0, chat.unread_count ?? 0),
});

/** The last active first. */
const inOrder = (chats: ReadonlyArray<KeptChat>) =>
  [...chats].sort((a, b) => (b.activeAt ?? 0) - (a.activeAt ?? 0));

/** The conversations of a successful reply that are not archived, each once, and how many could not be read. */
export const toCopy = (
  entries: ReadonlyArray<Chat | UnreadableItem>,
  loadedAt: number,
): ChatCopy => {
  const readable = entries.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
  const chats = new Map(
    readable.filter(({ status }) => status !== 'archived').map((chat) => [chat.id, keep(chat)]),
  );
  return {
    chats: inOrder([...chats.values()]),
    unreadable: entries.length - readable.length,
    loadedAt,
  };
};

export class ChatList extends Context.Service<
  ChatList,
  Pick<WorkspaceList<ChatCopy>, 'view' | 'refresh'> & {
    /**
     * Marks a conversation read on the server, then in the list, and says whether the server took it. It goes on when the
     * caller leaves.
     */
    readonly markRead: (place: PlaceId, id: ChatId) => Effect.Effect<boolean>;
    /** Puts a conversation just made in the list at once, and loads the list again for what the server adds to it. */
    readonly add: (place: PlaceId, chat: Chat) => Effect.Effect<void>;
  }
>()('chats/ChatList') {}

/** Whether a failure says that the conversation is not this person's to read any more. */
export const isGoneBy = ({ kind }: Failure) => kind === 'not-allowed' || kind === 'not-found';

/**
 * The kinds of live event after which a conversation may differ. A reply that failed or was stopped is told only as its
 * task's failure or cancellation (`server/internal/service/task.go`, at both bounds).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const chatKinds = ['chat', 'task'] as const;

/** The types of those kinds that change neither the list nor what is written in a conversation. */
export const quietChatTypes: ReadonlyArray<string> = [
  'chat:quick_actions',
  'chat:wakeup_changed',
  // Of a reply in any workspace, beside the event of its own.
  'chat:reply_notification',
  'task:queued',
  'task:coalesced',
  'task:dispatch',
  'task:running',
  'task:waiting_local_directory',
  'task:progress',
  'task:usage',
  'task:completed',
  'task:owner_completed',
  'task:message',
];

/** The person's conversations in the chosen workspace, kept current as every such list is, in memory alone. */
export const layer = Layer.effect(
  ChatList,
  Effect.gen(function* () {
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;
    // How often each conversation was marked read, so a list asked for before that does not bring its mark back.
    const marked = yield* Ref.make<ReadonlyMap<ChatId, number>>(new Map());
    // Those made here, so a list asked for before one was made does not leave it out.
    const made = yield* Ref.make<
      ReadonlyArray<{ readonly workspace: WorkspaceId; readonly chat: Chat }>
    >([]);
    const list = yield* makeWorkspaceList({
      name: 'chat',
      remembers: true,
      read: (workspace) =>
        Effect.gen(function* () {
          const before = yield* Ref.get(marked);
          const madeBefore = (yield* Ref.get(made)).length;
          const entries = yield* readChats(workspace);
          const after = yield* Ref.get(marked);
          const madeSince = (yield* Ref.get(made))
            .slice(madeBefore)
            .flatMap(({ workspace: its, chat }) => (its === workspace ? [chat] : []));
          return [
            // First, as the last entry of an ID is the one kept, and the server's says more.
            ...madeSince,
            ...entries.map((entry) =>
              isUnreadable(entry) || before.get(entry.id) === after.get(entry.id)
                ? entry
                : { ...entry, unread_count: 0 },
            ),
          ];
        }),
      toCopy,
      reloadKinds: chatKinds,
      quietTypes: quietChatTypes,
      retriesFirstLoad: true,
    });
    const mark = (place: PlaceId, id: ChatId) =>
      Effect.gen(function* () {
        // A request that failed only leaves the mark, and the page sends it again after its next load.
        const sent = yield* Effect.result(markChatRead(place.workspace, id));
        if (sent._tag === 'Failure') return false;
        yield* Ref.update(marked, (all) => new Map(all).set(id, (all.get(id) ?? 0) + 1));
        yield* list.amend(placeKey(place), (copy) => ({
          ...copy,
          chats: copy.chats.map((chat) => (chat.id === id ? { ...chat, unread: 0 } : chat)),
        }));
        return true;
      }).pipe(Effect.provide(client));
    return ChatList.of({
      view: list.view,
      refresh: list.refresh,
      markRead: (place, id) => Effect.flatMap(Effect.forkIn(mark(place, id), scope), Fiber.join),
      add: (place, chat) =>
        Effect.gen(function* () {
          yield* Ref.update(made, (all) => [...all, { workspace: place.workspace, chat }]);
          yield* list.amend(placeKey(place), (copy) =>
            copy.chats.some(({ id }) => id === chat.id)
              ? copy
              : { ...copy, chats: inOrder([keep(chat), ...copy.chats]) },
          );
          yield* Effect.forkIn(list.refresh, scope);
        }),
    });
  }),
);
