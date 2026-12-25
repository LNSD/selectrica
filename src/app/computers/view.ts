import { Effect, Option, Stream } from 'effect';
import { LiveConnection } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { AgentList } from '../../services/agents';
import { ComputerList } from '../../services/computers';
import { makeListHook } from '../request-state/list-view';

const list = Effect.gen(function* () {
  return yield* ComputerList;
});

/** The computers of the chosen workspace, as the screens read them. */
export const computersView = appRuntime.atom(Stream.unwrap(Effect.map(list, ({ view }) => view)));

/** The computers of the workspace a screen names, and whether they are a saved copy. */
export const useComputersOf = makeListHook(computersView);

/**
 * Loads the chosen workspace's computers, and the agents their cards count, again because the person asks, and dials at
 * once when live updates are waiting to reconnect. Its result is the time that held the computers back, if any.
 */
export const refreshComputers = appRuntime.fn(() =>
  Effect.gen(function* () {
    yield* (yield* LiveConnection).reconnectNow;
    const computers = yield* list;
    const agents = yield* AgentList;
    const [held] = yield* Effect.all([computers.refresh, agents.refresh], {
      concurrency: 'unbounded',
    });
    return held;
  }),
);

/** The list the Agents screen shows, from the same service. */
const useAgents = makeListHook(
  appRuntime.atom(
    Stream.unwrap(
      Effect.gen(function* () {
        return (yield* AgentList).view;
      }),
    ),
  ),
);

/** The agents on a workspace's computers as the phone has them, whether that is a saved copy, and how their load stands. */
export const useWorkspaceAgents = (workspace: WorkspaceId) => {
  const { ready, savedCopy } = useAgents(workspace);
  return {
    copy: Option.flatMap(Option.fromUndefinedOr(ready), ({ copy }) => copy),
    failure: Option.flatMap(Option.fromUndefinedOr(ready), ({ failure }) => failure),
    refreshing: ready?.refreshing === true,
    savedCopy,
  };
};
export type WorkspaceAgents = ReturnType<typeof useWorkspaceAgents>;
