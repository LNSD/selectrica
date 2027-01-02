import { Option } from 'effect';
import { useRef } from 'react';
import type { WorkspaceId } from '../../client/workspaces';
import type { ReadyList } from '../../services/workspace-list';
import { useAgentsOf } from '../agents/view';
import { useWork } from '../agents/work-view';
import { useComputersOf } from '../computers/view';
import { useMayBeStale } from '../request-state/saved-data';
import { type ListNow, type Settled, settle } from './settled';
import type { Team } from './summary';

/** How one list stands; `loadedAt` is undefined while the phone has no copy to show. */
const listNow = (
  {
    ready,
    savedCopy,
  }: { readonly ready: ReadyList<unknown> | undefined; readonly savedCopy: boolean },
  copy: { readonly loadedAt: number } | undefined,
): ListNow => ({
  loadedAt: copy?.loadedAt,
  savedCopy,
  refreshing: ready?.refreshing === true,
  // A reload runs with nothing but `behind` saying so, and one that failed is over.
  isDue:
    ready !== undefined && (ready.refreshing || (ready.behind && Option.isNone(ready.failure))),
});

/**
 * The team of the workspace a screen names, from what the Agents and Runtimes screens read, with no request of its own.
 * `stale` is whether one of the lists behind it is a saved copy rather than the current list, and `loadedAt` when the
 * oldest of them loaded, undefined while the phone has none.
 */
export const useTeam = (workspace: WorkspaceId | undefined) => {
  const agents = useAgentsOf(workspace);
  const computers = useComputersOf(workspace);
  const work = useWork(workspace);
  const agentsCopy = Option.getOrUndefined(agents.ready?.copy ?? Option.none());
  const computersCopy = Option.getOrUndefined(computers.ready?.copy ?? Option.none());

  // Every list the team is read from. What the agents work on decides who needs a person, so it is dated with them.
  const lists = {
    agents: listNow(agents, agentsCopy),
    tasks: listNow(work.tasks, work.tasks.copy),
    computers: listNow(computers, computersCopy),
  };
  const held = Object.values(lists).filter(({ loadedAt }) => loadedAt !== undefined);
  const stale = useMayBeStale(held.some(({ savedCopy }) => savedCopy));

  const team: Team = {
    // Tasks the server refuses this person never come, so nothing waits for them.
    awaitsTasks: work.tasks.copy === undefined && !work.tasks.refused,
    ...(agentsCopy === undefined
      ? {}
      : { agents: { all: agentsCopy.agents.map(work.of), unreadable: agentsCopy.unreadable } }),
    ...(computersCopy === undefined
      ? {}
      : { computers: { all: computersCopy.computers, unreadable: computersCopy.unreadable } }),
  };
  return {
    workspace,
    /** The agents' own list, for how its first load stands. */
    agents: agents.ready,
    /** Whether the phone's own copies have been read, which a screen waits for, as it does for the Agents screen. */
    isRead: agents.ready !== undefined && work.isRead,
    team,
    stale,
    lists,
    loadedAt:
      held.length === 0 ? undefined : Math.min(...held.flatMap(({ loadedAt }) => loadedAt ?? [])),
  };
};
export type TeamView = ReturnType<typeof useTeam>;

/**
 * The view as the page shows it: it stays while the lists catch up with a gap, and changes once (`settle`). It begins when
 * the phone's own copies have been read, so a view from before that is never held.
 */
export const useSettled = (view: TeamView): TeamView => {
  const last = useRef<Settled<TeamView> | undefined>(undefined);
  last.current = view.isRead ? settle(last.current, view) : undefined;
  return last.current?.shown ?? view;
};
