import { Effect, Stream } from 'effect';
import { LiveConnection } from '../../client/live';
import { appRuntime } from '../../runtime/runtime';
import { AgentList } from '../../services/agents';
import { AgentPictures } from '../../services/pictures';
import { makeListHook } from '../request-state/list-view';

const list = Effect.gen(function* () {
  return yield* AgentList;
});

/** The agents of the chosen workspace, as the screen reads them. */
export const agentsView = appRuntime.atom(Stream.unwrap(Effect.map(list, ({ view }) => view)));

/** The image file of each agent of the chosen workspace whose picture the phone holds. */
export const agentPictures = appRuntime.atom(
  Stream.unwrap(Effect.map(AgentPictures, ({ view }) => view)),
);

/**
 * Loads the chosen workspace's agents again because the person asks, and dials at once when live updates are waiting to
 * reconnect. Its result is the time that held the tap back, if any.
 */
export const refreshAgents = appRuntime.fn(() =>
  Effect.gen(function* () {
    yield* (yield* LiveConnection).reconnectNow;
    return yield* (yield* list).refresh;
  }),
);

/** The agents of the workspace a screen names, and whether they are a saved copy. */
export const useAgentsOf = makeListHook(agentsView);
