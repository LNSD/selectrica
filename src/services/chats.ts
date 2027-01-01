import {
  Context,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Queue,
  Stream,
} from 'effect';
import type { AgentId } from '../client/agents';
import { type Chat, type ChatId, markChatRead, readChats, readWorkingChats } from '../client/chats';
import type { Failure } from '../client/failure';
import { LiveConnection } from '../client/live';
import { canTryAgain } from '../client/retry';
import type { ClientServices } from '../client/services';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { timeOf } from './autopilots';
import { loadPolicy, retryDelay } from './load-policy';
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
  readonly isPinned: boolean;
  readonly isArchived: boolean;
  /** When its title or its place in the archive last changed, which tells an older reply from a newer one. */
  readonly changedAt: number | undefined;
}

/** The person's conversations in one workspace and when they loaded. */
export interface ChatCopy {
  /** Archived ones among them, in the order of the server: the pinned ones, then the last active first. */
  readonly chats: ReadonlyArray<KeptChat>;
  readonly unreadable: number;
  readonly loadedAt: number;
  /** Those an agent had work in when the server last said. A screen reads it from `useChatsOf`, which knows whether it still holds. */
  readonly working: ReadonlySet<ChatId>;
}

const nobodyWorks: ReadonlySet<ChatId> = new Set();

const keep = (chat: Chat): KeptChat => ({
  id: chat.id,
  title: chat.title?.trim() ?? '',
  agent: chat.agent_id || undefined,
  activeAt: timeOf(chat.last_message?.created_at) ?? timeOf(chat.updated_at),
  unread: Math.max(0, chat.unread_count ?? 0),
  isPinned: chat.pinned === true,
  isArchived: chat.status === 'archived',
  changedAt: timeOf(chat.updated_at),
});

/** The conversations of a successful reply, each once and as ordered there, and how many could not be read. */
export const toCopy = (
  entries: ReadonlyArray<Chat | UnreadableItem>,
  loadedAt: number,
  working: ReadonlySet<ChatId> = nobodyWorks,
): ChatCopy => {
  const readable = entries.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
  return {
    chats: [...new Map(readable.map((chat) => [chat.id, keep(chat)])).values()],
    unreadable: entries.length - readable.length,
    loadedAt,
    working,
  };
};

/** Those the list shows, and those it keeps out of the way. */
export const activeChats = ({ chats }: ChatCopy) => chats.filter(({ isArchived }) => !isArchived);
export const archivedChats = ({ chats }: ChatCopy) => chats.filter(({ isArchived }) => isArchived);

/** Puts one that is not pinned where the server would: after the pinned ones, by when it was last active. */
const byActivity = (chat: KeptChat, others: ReadonlyArray<KeptChat>): ReadonlyArray<KeptChat> => {
  const at = others.findIndex(
    ({ isPinned, activeAt }) => !isPinned && (activeAt ?? 0) <= (chat.activeAt ?? 0),
  );
  return at === -1 ? [...others, chat] : [...others.slice(0, at), chat, ...others.slice(at)];
};

/** What the server took of a change to one conversation. */
export type ChatChange = Partial<Pick<KeptChat, 'title' | 'isPinned' | 'isArchived' | 'unread'>>;

const withChange = (copy: ChatCopy, id: ChatId, change: ChatChange): ChatCopy => {
  const before = copy.chats.find((chat) => chat.id === id);
  if (before === undefined) return copy;
  const after = { ...before, ...change };
  if (after.isPinned === before.isPinned)
    return { ...copy, chats: copy.chats.map((chat) => (chat.id === id ? after : chat)) };
  const others = copy.chats.filter((chat) => chat.id !== id);
  // The one pinned last is first.
  return { ...copy, chats: after.isPinned ? [after, ...others] : byActivity(after, others) };
};
const withoutChat = (copy: ChatCopy, id: ChatId): ChatCopy =>
  copy.chats.some((chat) => chat.id === id)
    ? { ...copy, chats: copy.chats.filter((chat) => chat.id !== id) }
    : copy;

/** A list that loads, for which the server is asked where the agents work. */
interface Asking {
  readonly of: PlaceId;
  readonly arrived: Deferred.Deferred<void>;
}

/** A change made here, which a list asked for before it does not have. */
interface LocalChange {
  readonly workspace: WorkspaceId;
  readonly id: ChatId;
  /** Applied to a copy that has it already, it changes nothing. */
  readonly apply: (copy: ChatCopy) => ChatCopy;
  /**
   * Whether a list asked for after it lacks it all the same: a server can read its lists from a copy of its data that is
   * a moment behind.
   */
  readonly isMissing: (listed: KeptChat | undefined) => boolean;
}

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
    /** Puts what the server took of a change in the list, where a list asked for before it does not undo it. */
    readonly change: (place: PlaceId, reply: Chat, change: ChatChange) => Effect.Effect<void>;
    /** Takes a conversation the server has no more out of the list, whatever a later list says of it. */
    readonly drop: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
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
    // Every change made here, in order: read, new, changed and deleted conversations. Each stays until the app ends, and
    // none is ever removed, as a load counts how many there were when it began. Read and added to in one step with the
    // copy they change, so none falls between a list that arrives and the copy it replaces.
    const localChanges: Array<LocalChange> = [];
    // Where the agents work, as last heard, and in which place. Kept beside the copy too, as an answer may come before
    // the first list, when there is no copy to put it in.
    let known: { readonly place: string; readonly working: ReadonlySet<ChatId> } | undefined;
    // Only the newest list is asked for, and another one that loads stops the asking for the one before.
    const askings = yield* Queue.sliding<Asking>(1);
    const list: WorkspaceList<ChatCopy> = yield* makeWorkspaceList({
      name: 'chat',
      remembers: true,
      read: (workspace, of) =>
        Effect.gen(function* () {
          const before = localChanges.length;
          const arrived = yield* Deferred.make<void>();
          yield* Queue.offer(askings, { of, arrived });
          const entries = yield* readChats(workspace);
          yield* Deferred.succeed(arrived, undefined);
          return { workspace, place: placeKey(of), before, entries };
        }),
      toCopy: ({ workspace, place, before, entries }, loadedAt) => {
        const working = known?.place === place ? known.working : nobodyWorks;
        const listed = toCopy(entries, loadedAt, working);
        const byId = new Map(listed.chats.map((chat) => [chat.id, chat]));
        return localChanges
          .filter(
            (its, at) =>
              its.workspace === workspace && (at >= before || its.isMissing(byId.get(its.id))),
          )
          .reduce((copy, { apply }) => apply(copy), listed);
      },
      reloadKinds: chatKinds,
      quietTypes: quietChatTypes,
      retriesFirstLoad: true,
    });
    const hear = (of: PlaceId, working: ReadonlySet<ChatId>) =>
      Effect.suspend(() => {
        known = { place: placeKey(of), working };
        return list.amend(known.place, (copy) => ({ ...copy, working }));
      });
    // Work can have ended while nothing was connected. The list loads again for each connection, and until that is done
    // what it said before is no longer known.
    const connection = yield* LiveConnection;
    yield* Effect.forkScoped(
      Stream.runForEach(connection.accepted, () =>
        Effect.flatMap(
          Stream.runHead(list.view),
          Option.match({
            onNone: () => Effect.void,
            onSome: (view) => (view.status === 'ready' ? hear(view, nobodyWorks) : Effect.void),
          }),
        ),
      ),
    );
    const isConnected = Stream.filter(connection.changes, (live) =>
      Option.exists(live, ({ state }) => state === 'running'),
    );
    const ask = (of: PlaceId) => Effect.result(readWorkingChats(of.workspace));
    /**
     * The first ask for a list that loads. What was known before is forgotten `loadPolicy.workingLimit` after the list
     * arrived, unless the answer comes first: that ends the race, and the wait to forget with it.
     */
    const askForList = ({ of, arrived }: Asking) =>
      Effect.raceFirst(
        ask(of),
        Deferred.await(arrived).pipe(
          Effect.andThen(Effect.sleep(loadPolicy.workingLimit)),
          Effect.andThen(hear(of, nobodyWorks)),
          Effect.andThen(Effect.never),
        ),
      );
    /**
     * Asks where the agents work, one request whatever the number of conversations, and after a failure again with the
     * waits of `loadPolicy.retry`, only while connected: no event may come that loads the list again.
     */
    const askWorking = (asking: Asking) =>
      Effect.gen(function* () {
        const { of } = asking;
        let answer = yield* askForList(asking);
        let wait: Duration.Duration = loadPolicy.retry.first;
        while (answer._tag === 'Failure') {
          const { failure } = answer.failure;
          yield* hear(of, nobodyWorks);
          if (!canTryAgain(failure)) return;
          yield* Effect.sleep(retryDelay(failure, wait, yield* DateTime.now));
          yield* Stream.runHead(isConnected);
          wait = Duration.min(Duration.times(wait, 2), loadPolicy.retry.cap);
          answer = yield* ask(of);
        }
        yield* hear(of, answer.success);
      }).pipe(Effect.provide(client));
    yield* Effect.forkScoped(
      Stream.fromQueue(askings).pipe(
        Stream.switchMap((asking) => Stream.fromEffect(askWorking(asking))),
        Stream.runDrain,
      ),
    );
    const record = (place: PlaceId, its: Omit<LocalChange, 'workspace'>) =>
      Effect.suspend(() => {
        localChanges.push({ workspace: place.workspace, ...its });
        return list.amend(placeKey(place), its.apply);
      });
    const never = () => false;
    const mark = (place: PlaceId, id: ChatId) =>
      Effect.gen(function* () {
        // A request that failed only leaves the mark, and the page sends it again after its next load.
        const sent = yield* Effect.result(markChatRead(place.workspace, id));
        if (sent._tag === 'Failure') return false;
        yield* record(place, {
          id,
          apply: (copy) => withChange(copy, id, { unread: 0 }),
          isMissing: never,
        });
        return true;
      }).pipe(Effect.provide(client));
    return ChatList.of({
      view: list.view,
      refresh: list.refresh,
      markRead: (place, id) => Effect.flatMap(Effect.forkIn(mark(place, id), scope), Fiber.join),
      add: (place, chat) =>
        Effect.gen(function* () {
          yield* record(place, {
            id: chat.id,
            apply: (copy) =>
              copy.chats.some(({ id }) => id === chat.id)
                ? copy
                : { ...copy, chats: byActivity(keep(chat), copy.chats) },
            isMissing: never,
          });
          yield* Effect.forkIn(list.refresh, scope);
        }),
      change: (place, { id, updated_at }, change) => {
        const changedAt = timeOf(updated_at);
        return record(place, {
          id,
          apply: (copy) => withChange(copy, id, change),
          // A pin does not move the time, so a list that lacks it cannot be told from one after a change elsewhere.
          isMissing: (listed) =>
            changedAt !== undefined &&
            listed?.changedAt !== undefined &&
            listed.changedAt < changedAt,
        });
      },
      drop: (place, id) =>
        record(place, {
          id,
          apply: (copy) => withoutChat(copy, id),
          // No ID is given twice.
          isMissing: (listed) => listed !== undefined,
        }),
    });
  }),
);
