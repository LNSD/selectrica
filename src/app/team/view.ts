import { Option } from 'effect';
import { useRef } from 'react';
import type { WorkspaceId } from '../../client/workspaces';
import { useAgentsOf } from '../agents/view';
import { useWork } from '../agents/work-view';
import { useComputersOf } from '../computers/view';
import { useMayBeStale } from '../request-state/saved-data';
import type { Team } from './summary';

/** Whether a load of the list runs or is due. A reload runs with nothing but `behind` saying so, and one that failed is over. */
const isDue = (list: {
  readonly refreshing: boolean;
  readonly behind: boolean;
  readonly failure: Option.Option<unknown>;
}) => list.refreshing || (list.behind && Option.isNone(list.failure));

/**
 * The team of the workspace a screen names, from what the Agents and Runtimes screens read, with no request of its own.
 * `stale` is whether one of the lists behind it is a saved copy rather than the current list, and `loadedAt` when the
 * oldest of them loaded, undefined while the phone has none.
 */
export const useTeam = (workspace: WorkspaceId) => {
  const agents = useAgentsOf(workspace);
  const computers = useComputersOf(workspace);
  const work = useWork(workspace);
  const agentsCopy = Option.getOrUndefined(agents.ready?.copy ?? Option.none());
  const computersCopy = Option.getOrUndefined(computers.ready?.copy ?? Option.none());

  // What the agents work on decides who needs a person, so it is dated with them.
  const lists = [
    { ...agents, copy: agentsCopy },
    { ...work.tasks, copy: work.tasks.copy },
    { ...computers, copy: computersCopy },
  ].flatMap(({ ready, savedCopy, copy }) =>
    copy === undefined ? [] : [{ savedCopy, ready, loadedAt: copy.loadedAt }],
  );
  const stale = useMayBeStale(lists.some(({ savedCopy }) => savedCopy));

  const team: Team = {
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
    /** When each list loaded, undefined for one the phone has no copy of. */
    loads: [agentsCopy, work.tasks.copy, computersCopy].map((copy) => copy?.loadedAt),
    refreshing: lists.some(({ ready }) => ready?.refreshing === true),
    /** Whether a newer copy of one of the lists is still to come. */
    isDue: lists.some(({ ready }) => ready !== undefined && isDue(ready)),
    loadedAt: lists.length === 0 ? undefined : Math.min(...lists.map(({ loadedAt }) => loadedAt)),
  };
};
export type TeamView = ReturnType<typeof useTeam>;

/**
 * The view as the summary shows it. The lists of a team that catches up, at the start or after a gap, arrive one by one, and
 * each could move the rows. So the rows stay as they are, with their date, until each list has loaded again or no newer one
 * is to come, and move once. After that a live change shows as soon as its own list has it.
 */
export const useSettled = (view: TeamView): TeamView => {
  /** What is shown, and when its lists had loaded, while they still have to catch up with a gap. */
  const last = useRef<{ readonly shown: TeamView; readonly from: TeamView['loads'] | undefined }>(
    undefined,
  );
  const before = last.current?.shown.workspace === view.workspace ? last.current : undefined;
  const from = before?.from ?? (view.stale ? (before?.shown ?? view).loads : undefined);
  const catchesUp = from !== undefined && view.loads.some((at, list) => at === from[list]);
  const holds =
    catchesUp &&
    view.isDue &&
    before?.shown.team.agents !== undefined &&
    before.shown.team.computers !== undefined;
  const shown = holds ? { ...before.shown, stale: true } : view;
  last.current = { shown, from: catchesUp ? from : undefined };
  return shown;
};
