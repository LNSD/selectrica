import { Effect, Stream } from 'effect';
import { appRuntime } from '../../runtime/runtime';
import { AgentList } from '../../services/agents';

const list = Effect.gen(function* () {
  return yield* AgentList;
});

/** The agents of the chosen workspace, as the screen reads them. */
export const agentsView = appRuntime.atom(Stream.unwrap(Effect.map(list, ({ view }) => view)));

/** Loads the chosen workspace's agents again. */
export const refreshAgents = appRuntime.fn(() =>
  Effect.flatMap(list, (service) => service.refresh),
);
