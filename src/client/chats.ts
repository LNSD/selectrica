import { Option, Schema } from 'effect';
import * as Effect from 'effect/Effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { AgentId } from './agents';
import { readSignedIn, sendIgnoringBodySignedIn, sendSignedIn } from './call';
import { type FileId, MessageFile } from './files';
import { formOf, type ImageToUpload } from './form';
import type { Part } from './paging';
import { parameters } from './parameters';
import { TaskId } from './tasks';
import { isUnreadable, tolerantArray, tolerantOptional, type UnreadableItem } from './tolerant';
import { randomHex } from './transport';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

// Every shape here was read in `server/internal/handler/chat.go` and `server/pkg/db/queries/chat.sql` at Multica v0.15.0
// (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and v0.17.0 (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`), and those of the
// list, work, title, pin, archive, deletion and messages that wait at v0.19.2 (`88c2c27dfcafa429ed3a039a801a4921a18b630f`) as well. None of these
// routes answers that a feature is turned off. Their refusals are a 400, 403, 404 and 409, none with a `code`; a send that
// may not start the agent's work names why in `reason_code`, which is not one.

/**
 * The server-issued ID of a conversation. Only a decoder and a link make one.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const ChatId = Schema.String.pipe(Schema.brand('ChatId'));
export type ChatId = typeof ChatId.Type;

/**
 * One entry of `GET /api/chat/sessions`. Its open values are kept as sent. The start of the last message comes with it and
 * is dropped here but for its time.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const Chat = Schema.Struct({
  id: ChatId,
  title: tolerantOptional(Schema.String),
  agent_id: tolerantOptional(AgentId),
  /** `active` or `archived`, one word of an open set. */
  status: tolerantOptional(Schema.String),
  /** How many replies of the agent came since the person last read it. */
  unread_count: tolerantOptional(Schema.Number),
  /** Null when nothing was written yet. */
  last_message: tolerantOptional(Schema.Struct({ created_at: Schema.String })),
  /** Moves with a change of its title or of whether it is archived, and not with its pin. */
  updated_at: tolerantOptional(Schema.String),
  pinned: tolerantOptional(Schema.Boolean),
});
export type Chat = typeof Chat.Type;

/**
 * The person's own conversations in one workspace, whole, the archived ones among them. The pinned ones come first, the one
 * pinned last before the others, and then those active last. When each was pinned is not sent, so only the server can tell
 * their order.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readChats = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load chats',
    HttpClientRequest.get('/api/chat/sessions', { urlParams: { status: 'all' } }).pipe(
      inWorkspace(workspaceId),
    ),
    tolerantArray(Chat),
  );

/**
 * One piece of work an agent has in a conversation of the person, whether it runs or waits for its turn.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const PendingChatTask = Schema.Struct({ chat_session_id: ChatId });

/**
 * The work that has not ended in any of the person's conversations in a workspace.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const PendingChatTasks = Schema.Struct({ tasks: tolerantArray(PendingChatTask) });

/**
 * The conversations in which an agent has work, all of them in one request however many there are. The server leaves out
 * those with an agent the person may not use, and at v0.19.2 also work that is held for two-step verification.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readWorkingChats = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load working chats',
    HttpClientRequest.get('/api/chat/pending-tasks').pipe(inWorkspace(workspaceId)),
    PendingChatTasks,
  ).pipe(
    Effect.map(
      ({ tasks }): ReadonlySet<ChatId> =>
        new Set(tasks.flatMap((task) => (isUnreadable(task) ? [] : [task.chat_session_id]))),
    ),
  );

/**
 * What the server suggests the person writes next: a short name for it, and the whole message.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const FollowUp = Schema.Struct({ label: Schema.String, prompt: Schema.String });

/**
 * One message of a conversation. Its open values are kept as sent.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const ChatMessage = Schema.Struct({
  id: Schema.String,
  /** `user` or `assistant`, one word of an open set. */
  role: tolerantOptional(Schema.String),
  /** What was written; of a reply that failed, the raw text of the error. */
  content: tolerantOptional(Schema.String),
  created_at: tolerantOptional(Schema.String),
  /** Why the agent failed, on the message that stands for its reply; null on any other. */
  failure_reason: tolerantOptional(Schema.String),
  /** What it is beside a plain message, one word of an open set. */
  message_kind: tolerantOptional(Schema.String),
  attachments: tolerantOptional(tolerantArray(MessageFile)),
  /** The work the message asked for, or the work it is the reply of. */
  task_id: tolerantOptional(TaskId),
  /** How long the work of a reply took, in milliseconds; null on any other message. */
  elapsed_ms: tolerantOptional(Schema.Number),
  quick_actions: tolerantOptional(tolerantArray(FollowUp)),
});
export type ChatMessage = typeof ChatMessage.Type;

/**
 * Where the messages before a part start. The server takes both values or neither.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const ChatCursor = Schema.Struct({ created_at: Schema.String, id: Schema.String });
export type ChatCursor = typeof ChatCursor.Type;

/**
 * One part of a conversation, its messages from the oldest to the newest.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const ChatMessages = Schema.Struct({
  messages: tolerantArray(ChatMessage),
  has_more: Schema.Boolean,
  next_cursor: tolerantOptional(ChatCursor),
});

/** How many messages are read at once; the server gives at most 100. */
export const messagesAtOnce = 50;

/**
 * The newest messages of a conversation, or those just before `before`.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readChatMessages = (
  workspaceId: WorkspaceId,
  id: ChatId,
  before: Option.Option<ChatCursor>,
) =>
  readSignedIn(
    'load chat messages',
    HttpClientRequest.get(`/api/chat/sessions/${encodeURIComponent(id)}/messages/page`, {
      urlParams: {
        limit: messagesAtOnce,
        ...Option.match(before, {
          onNone: () => ({}),
          onSome: (from) => ({ before_created_at: from.created_at, before_id: from.id }),
        }),
      },
    }).pipe(inWorkspace(workspaceId)),
    ChatMessages,
  ).pipe(
    Effect.map(
      ({ messages, has_more, next_cursor }): Part<ChatMessage | UnreadableItem, ChatCursor> => ({
        items: messages,
        next: has_more ? Option.fromNullishOr(next_cursor) : Option.none(),
      }),
    ),
  );

/**
 * Marks every reply of a conversation read, up to when the server answers. It is sent once.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const markChatRead = (workspaceId: WorkspaceId, id: ChatId) =>
  sendIgnoringBodySignedIn(
    'mark chat read',
    HttpClientRequest.post(`/api/chat/sessions/${encodeURIComponent(id)}/read`).pipe(
      inWorkspace(workspaceId),
    ),
  );

/**
 * A turn that waits after the one that runs. That of a message has the message's ID and text, and not its files; one that a
 * wakeup asked for has `wakeup_id` and no text.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const QueuedTurn = Schema.Struct({
  task_id: TaskId,
  message_id: tolerantOptional(Schema.String),
  content: tolerantOptional(Schema.String),
  created_at: tolerantOptional(Schema.String),
  wakeup_id: tolerantOptional(Schema.String),
});
export type QueuedTurn = typeof QueuedTurn.Type;

/**
 * The work an agent has in a conversation: the task that answers now, and the messages that wait for their turn after it,
 * which the server leaves out of the conversation until then.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const ChatWork = Schema.Struct({
  /** Absent when the agent has nothing to do here. */
  task_id: tolerantOptional(TaskId),
  /** When that task was made. */
  created_at: tolerantOptional(Schema.String),
  /** Whether the server takes a message during a reply, which then waits. It is sent also when there is no work. */
  supports_queue: tolerantOptional(Schema.Boolean),
  /** Whether the reply that runs takes a message into itself. It is false until the agent's computer has begun. */
  can_supplement: tolerantOptional(Schema.Boolean),
  /** In the order they are answered. */
  queued_tasks: tolerantOptional(tolerantArray(QueuedTurn)),
});
export type ChatWork = typeof ChatWork.Type;

/**
 * What the agent is doing in a conversation.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readChatWork = (workspaceId: WorkspaceId, id: ChatId) =>
  readSignedIn(
    'load chat work',
    HttpClientRequest.get(`/api/chat/sessions/${encodeURIComponent(id)}/pending-task`).pipe(
      inWorkspace(workspaceId),
    ),
    ChatWork,
  );

/**
 * What the server says of a message it took.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const SentChatMessage = Schema.Struct({
  message_id: Schema.String,
  message_created_at: tolerantOptional(Schema.String),
  /** The files of the message that are now part of it. One that was asked for and is not here was left out. */
  attachment_ids: tolerantOptional(Schema.Array(Schema.String)),
  /** The turn that answers it. */
  task_id: tolerantOptional(TaskId),
  /** Whether it waits for another turn to end. */
  queued: tolerantOptional(Schema.Boolean),
});

/**
 * Uploads an image for a message about to be sent, once, and yields it as a file of that message. `chat` is undefined for
 * a conversation that is not made yet, whose first message can hold it all the same. Until a message does, nobody but the
 * person finds it, and the server keeps it: none of its code removes one that is never sent. It refuses a file over
 * `parameters.chatUpload.bytes`, and no kind of file.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const uploadChatImage = (
  workspaceId: WorkspaceId,
  chat: ChatId | undefined,
  image: ImageToUpload,
) =>
  Effect.flatMap(randomHex, (boundary) => {
    const form = formOf(chat === undefined ? {} : { chat_session_id: chat }, image, boundary);
    return sendSignedIn(
      'upload chat image',
      HttpClientRequest.bodyUint8Array(
        HttpClientRequest.post('/api/upload-file'),
        form.body,
        form.contentType,
      ).pipe(inWorkspace(workspaceId)),
      MessageFile,
      { userEntered: true, waitLimit: parameters.chatUpload.wait },
    );
  });

/**
 * Sends a message to the agent of a conversation, once. `submission` is a UUID for this one attempt: Android's HTTP client
 * can send a request again by itself when a connection it kept turns out to be closed, and the server answers a second
 * request with the same ID as it did the first, with no second message. It refuses that ID with another text or other files.
 * A message without text is refused, also with a file.
 *
 * With `steer` it goes into the reply that runs, before any message that waits. Where that reply takes none it waits like
 * any other, and the answer says so. The server refuses a repeat under the same ID with another `steer`.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const sendChatMessage = (
  workspaceId: WorkspaceId,
  id: ChatId,
  {
    content,
    submission,
    files = [],
    steer = false,
  }: {
    readonly content: string;
    readonly submission: string;
    readonly files?: ReadonlyArray<FileId>;
    readonly steer?: boolean;
  },
) =>
  sendSignedIn(
    'send chat message',
    HttpClientRequest.bodyJsonUnsafe(
      HttpClientRequest.post(`/api/chat/sessions/${encodeURIComponent(id)}/messages`),
      {
        content,
        submission_id: submission,
        ...(files.length > 0 && { attachment_ids: files }),
        ...(steer && { steer }),
      },
    ).pipe(inWorkspace(workspaceId)),
    SentChatMessage,
  );

/**
 * What the server says of a stop. It hands a message back only when it stopped the work before the agent had written
 * anything: the message is then gone from the conversation, and no later reply has its text. Nothing is handed back for
 * work that had ended or was stopped already.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const StoppedReply = Schema.Struct({
  cancelled_chat_message: tolerantOptional(
    Schema.Struct({
      message_id: Schema.String,
      content: Schema.String,
      restore_to_input: Schema.Boolean,
      /** Its files, which can go with another message again. */
      attachments: tolerantOptional(tolerantArray(MessageFile)),
    }),
  ),
});

/**
 * Stops the work of an agent in a conversation, once, and none that waits after it. The server can also hand a message back
 * in a later reply, to a client that declares `chat-draft-restore-v1`; this one does not, so what comes back is all in this
 * reply (`server/internal/service/task.go`, at both bounds).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const stopChatWork = (workspaceId: WorkspaceId, task: TaskId) =>
  sendSignedIn(
    'stop chat reply',
    HttpClientRequest.post(`/api/tasks/${encodeURIComponent(task)}/cancel`).pipe(
      inWorkspace(workspaceId),
    ),
    StoppedReply,
  );

/**
 * Takes a message that waits out of the conversation, once. To `edit` it, the reply has its text and files, and the server
 * also keeps them as a `DraftRestore`; to `remove` it, neither. It is not accepted once the message no longer waits: its turn
 * came, or it was taken out before.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const takeOutQueued = (
  workspaceId: WorkspaceId,
  id: ChatId,
  task: TaskId,
  to: 'edit' | 'remove',
) =>
  sendSignedIn(
    'take out waiting chat message',
    HttpClientRequest.post(`/api/tasks/${encodeURIComponent(task)}/cancel`, {
      urlParams: { expected_status: 'queued', chat_session_id: id, queue_action: to },
    }).pipe(inWorkspace(workspaceId)),
    StoppedReply,
  );

/**
 * A message the server took out of a conversation for the person to edit, until a client says that it has it. Its ID is that
 * of the message.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const DraftRestore = Schema.Struct({
  id: Schema.String,
  content: Schema.String,
  attachments: tolerantOptional(tolerantArray(MessageFile)),
});

/**
 * All of them of one conversation.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const DraftRestores = Schema.Struct({ restores: tolerantArray(DraftRestore) });

/**
 * The messages taken out of a conversation to edit that no client has said it has.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readDraftRestores = (workspaceId: WorkspaceId, id: ChatId) =>
  readSignedIn(
    'load chat drafts',
    HttpClientRequest.get(`/api/chat/sessions/${encodeURIComponent(id)}/draft-restores`).pipe(
      inWorkspace(workspaceId),
    ),
    DraftRestores,
  );

/**
 * Says that the phone has one, so that no other client puts its text in a field too.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const dropDraftRestore = (workspaceId: WorkspaceId, id: ChatId, restore: string) =>
  sendIgnoringBodySignedIn(
    'drop chat draft',
    HttpClientRequest.delete(
      `/api/chat/sessions/${encodeURIComponent(id)}/draft-restores/${encodeURIComponent(restore)}`,
    ).pipe(inWorkspace(workspaceId)),
  );

/** What the server writes in place of a reply that was stopped once the agent had begun; no field says that it was. */
export const stoppedContent = 'Stopped.';

/**
 * Makes a conversation with an agent, once, and yields it as the list would give it. The server makes it at this request,
 * empty, and lists it from then on, message or none. It does not recognise a repeat: each request makes another. It
 * checks that the person may give the agent work, and not whether the agent has a computer to run on, which it says only
 * as the first message is sent. That message gives the conversation its title.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const createChat = (workspaceId: WorkspaceId, agent: AgentId) =>
  sendSignedIn(
    'start chat',
    HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post('/api/chat/sessions'), {
      agent_id: agent,
    }).pipe(inWorkspace(workspaceId)),
    Chat,
  );

/**
 * Deletes a conversation with all that is in it. One that is gone already is not found.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const deleteChat = (workspaceId: WorkspaceId, id: ChatId) =>
  sendIgnoringBodySignedIn(
    'delete chat',
    HttpClientRequest.delete(`/api/chat/sessions/${encodeURIComponent(id)}`).pipe(
      inWorkspace(workspaceId),
    ),
  );

/** How many characters a title may have; the server refuses a longer one, and one of spaces alone. */
export const longestTitle = 200;

/**
 * Gives a conversation another title and yields it as it then is. The same title again changes nothing the person sees.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const renameChat = (workspaceId: WorkspaceId, id: ChatId, title: string) =>
  sendSignedIn(
    'rename chat',
    HttpClientRequest.bodyJsonUnsafe(
      HttpClientRequest.patch(`/api/chat/sessions/${encodeURIComponent(id)}`),
      { title },
    ).pipe(inWorkspace(workspaceId)),
    Chat,
    { userEntered: true },
  );

/**
 * Pins a conversation or takes its pin away, and yields it as it then is. One pinned already keeps its place among them.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const pinChat = (workspaceId: WorkspaceId, id: ChatId, to: { readonly pinned: boolean }) =>
  sendSignedIn(
    'pin chat',
    HttpClientRequest.bodyJsonUnsafe(
      HttpClientRequest.patch(`/api/chat/sessions/${encodeURIComponent(id)}/pin`),
      to,
    ).pipe(inWorkspace(workspaceId)),
    Chat,
  );

/**
 * Archives a conversation or takes it out of the archive, and yields it as it then is. An archived one takes no message.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const archiveChat = (
  workspaceId: WorkspaceId,
  id: ChatId,
  to: { readonly archived: boolean },
) =>
  sendSignedIn(
    'archive chat',
    HttpClientRequest.bodyJsonUnsafe(
      HttpClientRequest.patch(`/api/chat/sessions/${encodeURIComponent(id)}/archive`),
      to,
    ).pipe(inWorkspace(workspaceId)),
    Chat,
  );
