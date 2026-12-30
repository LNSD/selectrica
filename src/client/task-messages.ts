import { Effect, Option, Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { readSignedIn } from './call';
import type { TaskId } from './tasks';
import { isUnreadable, tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * One entry of what an agent did in a task: words it wrote, a tool it used or what that gave back. Its open values are kept
 * as sent. Read in `server/pkg/protocol/messages.go` and `server/internal/handler/daemon.go` at Multica v0.15.0
 * (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and v0.17.0 (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const TaskMessage = Schema.Struct({
  /** Its place among the entries of its task, from 1 on. */
  seq: Schema.Number,
  /** `text`, `thinking`, `tool_use`, `tool_result` or `error`, one word of an open set. */
  type: Schema.String,
  /** Ties what a tool gave back to its use. Not every agent tool gives one. */
  call_id: tolerantOptional(Schema.String),
  tool: tolerantOptional(Schema.String),
  content: tolerantOptional(Schema.String),
  /** What the tool was given, by names of the tool's own. */
  input: tolerantOptional(Schema.Record(Schema.String, Schema.Unknown)),
  /** The first 8 KB of what the tool gave back. */
  output: tolerantOptional(Schema.String),
  output_truncated: tolerantOptional(Schema.Boolean),
  created_at: tolerantOptional(Schema.String),
  /** The agent keeps its details from this person: input, output and content are left out. */
  details_hidden: tolerantOptional(Schema.Boolean),
});
export type TaskMessage = typeof TaskMessage.Type;

/**
 * What an agent did in a task, whole or only what came after the entry `after`, in order.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readTaskMessages = (
  workspaceId: WorkspaceId,
  id: TaskId,
  after: Option.Option<number>,
) =>
  readSignedIn(
    'load steps',
    HttpClientRequest.get(`/api/tasks/${encodeURIComponent(id)}/messages`, {
      urlParams: Option.match(after, { onNone: () => ({}), onSome: (since) => ({ since }) }),
    }).pipe(inWorkspace(workspaceId)),
    tolerantArray(TaskMessage),
  );

/** What the agent had written in a task, without its steps; empty when it had written nothing. */
export const readWrittenText = (workspaceId: WorkspaceId, id: TaskId) =>
  Effect.map(readTaskMessages(workspaceId, id, Option.none()), (entries) =>
    entries
      // Its text comes in pieces, to be put together as they are.
      .flatMap((entry) =>
        isUnreadable(entry) || entry.type !== 'text' ? [] : [entry.content ?? ''],
      )
      .join('')
      .trim(),
  );

/** @server present by Multica v0.15.0, unconfirmed (no release before it was searched) */
const TaskMessageEvent = Schema.Struct({
  payload: Schema.Struct({ task_id: Schema.String, ...TaskMessage.fields }),
});

/**
 * The entry that a `task:message` event brings, and its task. It names no conversation.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const decodeTaskMessageEvent = Schema.decodeUnknownOption(TaskMessageEvent, {
  errors: 'all',
});
