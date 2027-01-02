import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Effect, Option, Stream } from 'effect';
import { useEffect, useState } from 'react';
import type { AccountId } from '../../client/account';
import { LiveConnection } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { SquadPictures } from '../../services/pictures';
import { type KeptSquad, SquadList } from '../../services/squads';
import { useMembersOf } from '../agents/owner';
import { type ShownList, shownList, shownTasks } from '../agents/saved-copy';
import { useAgentsOf } from '../agents/view';
import { useWork } from '../agents/work-view';
import { usePullControl } from '../pull-control';
import { makeListHook } from '../request-state/list-view';
import { useMayBeStale } from '../request-state/saved-data';

const squadsView = appRuntime.atom(Stream.unwrap(Effect.map(SquadList, ({ view }) => view)));

/** The image file of each squad of the chosen workspace whose picture the phone holds. */
export const squadPictures = appRuntime.atom(
  Stream.unwrap(Effect.map(SquadPictures, ({ view }) => view)),
);

/** Loads the squads again because the person asks, and dials at once, as `refreshAgents` does the agents. */
export const refreshSquads = appRuntime.fn(() =>
  Effect.gen(function* () {
    yield* (yield* LiveConnection).reconnectNow;
    return yield* (yield* SquadList).refresh;
  }),
);

const openedSquads = appRuntime.fn(() => Effect.flatMap(SquadList, ({ opened }) => opened));

/**
 * Reads the squads again as a screen of them opens; coming back to one still open is no opening. The list stays as it was
 * left while a place is current, so it opens each time it turns current.
 */
export const useReadOnOpening = (isCurrent = true) => {
  const read = useAtomSet(openedSquads);
  useEffect(() => {
    if (isCurrent) read();
  }, [read, isCurrent]);
};

/** The control of a page that is pulled down to load the squads again. */
export const usePullToRefresh = () => {
  const refresh = useAtomSet(refreshSquads);
  const { waiting } = useAtomValue(refreshSquads);
  // A load that a button asked for shows on that button.
  const [pulled, setPulled] = useState(false);
  if (pulled && !waiting) setPulled(false);
  return usePullControl({
    refreshing: pulled,
    onRefresh: () => {
      refresh();
      setPulled(true);
    },
  });
};

const useSquadsOf = makeListHook(squadsView);

/**
 * The squads of the workspace a screen names, with what the agents' own lists say of their members. `isRead` is whether
 * the phone's copies have been read; a screen waits for that and never for the server.
 */
export const useSquads = (workspace: WorkspaceId) => {
  const { ready, savedCopy } = useSquadsOf(workspace);
  const agents = useAgentsOf(workspace);
  const work = useWork(workspace);
  const people = useMembersOf(workspace);
  const isStale = useMayBeStale(savedCopy);

  const copy = ready === undefined ? undefined : Option.getOrUndefined(ready.copy);
  const agentCopy =
    agents.ready === undefined ? undefined : Option.getOrUndefined(agents.ready.copy);
  const names = Option.match(people.ready?.copy ?? Option.none(), {
    onNone: () => new Map<AccountId, string>(),
    onSome: ({ members }) => new Map(members.map(({ id, name }) => [id, name.trim()] as const)),
  });
  const byId = new Map((agentCopy?.agents ?? []).map((agent) => [agent.id, agent] as const));
  /** Every list that what is shown rests on, for its date. */
  const lists: ReadonlyArray<ShownList> = [
    ...shownList({ ready, savedCopy }),
    ...shownList(agents),
    ...shownTasks(work.tasks),
  ];

  return {
    isRead:
      ready !== undefined &&
      agents.ready !== undefined &&
      people.ready !== undefined &&
      work.isRead,
    ready,
    copy,
    /** Whether who is in a squad may be out of date. */
    isStale,
    lists,
    now: { agents: byId, of: work.of },
    /** The name of the leader: null for one the Agents list does not have, undefined while that list never loaded. */
    leaderOf: ({ leader }: KeptSquad) =>
      agentCopy === undefined ? undefined : (byId.get(leader)?.name ?? null),
    agentsLoaded: agentCopy !== undefined,
    /** A person's name, undefined when the phone has none; never an ID. */
    personOf: (id: AccountId) => names.get(id) || undefined,
  };
};
export type SquadsShown = ReturnType<typeof useSquads>;
