import { Context, Layer, Schema } from 'effect';
import { AgentId } from '../client/agents';
import { readTasks, type Task, TaskId, taskPlace } from '../client/tasks';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { type ListView, makeWorkspaceList, type WorkspaceList } from './workspace-list';

/** The issue a task is on. */
const Issue = Schema.Struct({
  id: Schema.String,
  identifier: Schema.String,
  title: Schema.String,
});

/**
 * A task as the phone keeps it (adr-014 decision 15): one that waits or runs, or whose state the app does not know, and
 * nothing of what was asked or answered in it. `issue` is absent for a task with none, and for one the reader may not
 * see into; its kind says what it is instead.
 */
const KeptTask = Schema.Struct({
  id: TaskId,
  agent: AgentId,
  /** The state as sent, unknown values included. */
  state: Schema.String,
  created: Schema.optionalKey(Schema.String),
  started: Schema.optionalKey(Schema.String),
  issue: Schema.optionalKey(Issue),
  /** The server's word for what asked for it, kept only without an issue. */
  kind: Schema.optionalKey(Schema.String),
  restricted: Schema.optionalKey(Schema.Literal(true)),
});
export type KeptTask = typeof KeptTask.Type;

/** The last successful snapshot of one workspace and when it loaded, as the agents' `Copy` is. */
const Copy = Schema.Struct({
  tasks: Schema.Array(KeptTask),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type TaskCopy = typeof Copy.Type;

const keep = (task: Task, state: string): KeptTask => {
  const { created_at, started_at, issue_id, issue_identifier, issue_title, kind } = task;
  const restricted = task.restricted === true;
  const issue =
    !restricted && issue_id && issue_identifier && issue_title
      ? { id: issue_id, identifier: issue_identifier, title: issue_title }
      : undefined;
  return {
    id: task.id,
    agent: task.agent_id,
    state,
    ...(created_at ? { created: created_at } : {}),
    ...(started_at ? { started: started_at } : {}),
    ...(issue === undefined ? (kind ? { kind } : {}) : { issue }),
    ...(restricted ? { restricted } : {}),
  };
};

/** The tasks of a successful snapshot that are not over, each once, and how many entries could not be read. */
export const toCopy = (
  entries: ReadonlyArray<Task | UnreadableItem>,
  loadedAt: number,
): TaskCopy => {
  const seen = new Set<TaskId>();
  const tasks: Array<KeptTask> = [];
  for (const entry of entries) {
    if (isUnreadable(entry) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    const state = typeof entry.status === 'string' ? entry.status : entry.status.value;
    if (taskPlace(state) !== 'finished') tasks.push(keep(entry, state));
  }
  return { tasks, unreadable: entries.filter(isUnreadable).length, loadedAt };
};

/** What the screens show of the chosen workspace's tasks. */
export type TasksView = ListView<TaskCopy>;

export class TaskList extends Context.Service<
  TaskList,
  Pick<WorkspaceList<TaskCopy>, 'view' | 'refresh'>
>()('tasks/TaskList') {}

/**
 * The kinds of live event after which a task, or whose tasks this person may see, may differ.
 *
 * @server since Multica v0.1.8
 */
const reloadKinds = ['task', 'agent'];

/**
 * What a running task says and costs. They change no task's state and come many times a minute.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-004 decision 33)
 */
const quietTypes = ['task:message', 'task:progress', 'task:usage'];

/** What the agents of the chosen workspace are working on, kept and kept current as every such list is. */
export const layer = Layer.effect(
  TaskList,
  makeWorkspaceList({
    name: 'task',
    record: { key: 'tasks', schema: Copy },
    read: readTasks,
    toCopy,
    reloadKinds,
    quietTypes,
    retriesFirstLoad: true,
  }),
);
