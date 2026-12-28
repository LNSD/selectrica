import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { AgentId } from './agents';
import { readSignedIn } from './call';
import { openLiterals, tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * The server-issued ID of a task: one run of an agent, waiting, running or over. Only a decoder makes one.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 33)
 */
export const TaskId = Schema.String.pipe(Schema.brand('TaskId'));
export type TaskId = typeof TaskId.Type;

/**
 * Where a task stands in each state the app knows. `dispatched` is one its computer has taken and not started yet, which
 * the server counts as work under way, as it does in the agent's own state (adr-004 decision 33).
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 33)
 */
const standsIn = {
  queued: 'waiting',
  waiting_local_directory: 'waiting',
  deferred: 'waiting',
  dispatched: 'running',
  running: 'running',
  completed: 'finished',
  failed: 'finished',
  cancelled: 'finished',
} as const;

/** @server present by Multica v0.1.8, unconfirmed (adr-004 decision 33) */
export const TaskState = openLiterals(Object.keys(standsIn) as Array<keyof typeof standsIn>);

/** The states of a task that is over. */
export type EndedState = {
  [S in keyof typeof standsIn]: (typeof standsIn)[S] extends 'finished' ? S : never;
}[keyof typeof standsIn];

/** Whether `state`, as sent, is one the app knows to be over. */
export const isEnded = (state: string): state is EndedState => taskPlace(state) === 'finished';

/** Whether a task in `state`, as sent, waits, runs or is over; undefined for a state the app does not know. */
export const taskPlace = (state: string) =>
  Object.hasOwn(standsIn, state) ? standsIn[state as keyof typeof standsIn] : undefined;

/**
 * One entry of `GET /api/agent-task-snapshot`: only what the app shows (adr-004 decision 33). Every other property is
 * dropped here, comment, chat and trigger texts among them, so none reaches storage or a log.
 *
 * @server present by Multica v0.2.20, unconfirmed (adr-004 decision 33)
 */
export const Task = Schema.Struct({
  id: TaskId,
  agent_id: AgentId,
  status: TaskState,
  created_at: tolerantOptional(Schema.String),
  started_at: tolerantOptional(Schema.String),
  /** Empty for a task with no issue. */
  issue_id: tolerantOptional(Schema.String),
  /** @server present by Multica v0.15.0, unconfirmed (adr-004 decision 33) */
  issue_identifier: tolerantOptional(Schema.String),
  /** @server present by Multica v0.15.0, unconfirmed (adr-004 decision 33) */
  issue_title: tolerantOptional(Schema.String),
  /** What asked for the task, such as `chat`. */
  kind: tolerantOptional(Schema.String),
  /** The task is in a place this reader may not see into. @server present by Multica v0.8.2, unconfirmed (adr-004 decision 33) */
  restricted: tolerantOptional(Schema.Boolean),
});
export type Task = typeof Task.Type;

/**
 * The tasks of one workspace that wait or run, and each agent's latest finished one, whole, for the agents the caller may
 * see (adr-004 decision 33). A guest gets an empty list. `no-store` keeps the reply, which carries texts the app never
 * reads, out of the platform's HTTP cache, which sign-out would not reach.
 *
 * @server present by Multica v0.2.20, unconfirmed (adr-004 decision 33)
 */
export const readTasks = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load tasks',
    HttpClientRequest.get('/api/agent-task-snapshot', {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    tolerantArray(Task),
  );
