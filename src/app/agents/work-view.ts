import { Effect, Option, Stream } from 'effect';
import type { Failure } from '../../client/failure';
import { LiveConnection } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import type { Kept } from '../../services/agents';
import type { Computer } from '../../services/computers';
import { TaskList } from '../../services/tasks';
import { useComputersOf } from '../computers/view';
import { makeListHook } from '../request-state/list-view';
import { useMayBeStale } from '../request-state/saved-data';
import { agentNow } from './standing';
import { useAgentsOf } from './view';

const tasksView = appRuntime.atom(Stream.unwrap(Effect.map(TaskList, ({ view }) => view)));
const useTasksOf = makeListHook(tasksView);

/** Loads what the agents are working on again, and nothing else, as `refreshAgents` does the agents. */
export const refreshTasks = appRuntime.fn(() =>
  Effect.gen(function* () {
    yield* (yield* LiveConnection).reconnectNow;
    return yield* (yield* TaskList).refresh;
  }),
);

/** A server that will not tell this person what the agents work on, which is no failure to show them. */
const refusals: ReadonlyArray<Failure['kind']> = ['not-allowed', 'not-found', 'feature-turned-off'];

const noComputers: ReadonlyArray<Computer> = [];

/**
 * What the agents of the workspace a screen names are working on. `isRead` is whether the phone's own copies have been
 * read: a screen waits for that, and never for the server, so no row starts in one group and moves to another.
 */
export const useWork = (workspace: WorkspaceId | undefined) => {
  const agents = useAgentsOf(workspace);
  const tasks = useTasksOf(workspace);
  const computers = useComputersOf(workspace);
  // A copy still being refreshed may be hours old, so it claims nothing live until the reply.
  const agentsSaved = useMayBeStale(agents.savedCopy) || agents.ready?.refreshing === true;
  const tasksSaved = useMayBeStale(tasks.savedCopy) || tasks.ready?.refreshing === true;
  const computersSaved = useMayBeStale(computers.savedCopy) || computers.ready?.refreshing === true;

  const refused = Option.exists(tasks.ready?.failure ?? Option.none<Failure>(), ({ kind }) =>
    refusals.includes(kind),
  );
  const copy =
    tasks.ready === undefined || refused ? undefined : Option.getOrUndefined(tasks.ready.copy);
  const listed = Option.match(computers.ready?.copy ?? Option.none(), {
    onNone: () => noComputers,
    onSome: (known) => known.computers,
  });

  return {
    isRead: tasks.ready !== undefined && computers.ready !== undefined,
    of: (agent: Kept) =>
      agentNow(agent, {
        computers: listed,
        tasks: copy?.tasks,
        saved: { agents: agentsSaved, tasks: tasksSaved, computers: computersSaved },
      }),
    /** The tasks' own list; `copy` is absent when none is held or the server refused it. */
    tasks: { ready: tasks.ready, savedCopy: tasks.savedCopy, saved: tasksSaved, refused, copy },
    computersSaved,
  };
};
export type WorkView = ReturnType<typeof useWork>;
