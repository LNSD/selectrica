import { Effect, Stream } from 'effect';
import { LiveConnection } from '../../client/live';
import { appRuntime } from '../../runtime/runtime';
import { AgentList } from '../../services/agents';
import { SkillList } from '../../services/skills';
import { makeListHook } from '../request-state/list-view';

/** The skills of the workspace a screen names, and whether they are a saved copy. */
export const useSkillsOf = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(SkillList, ({ view }) => view))),
);

/**
 * Loads the chosen workspace's skills, and the agents their cards name, again because the person asks, and dials at once
 * when live updates are waiting to reconnect. Its result is the time that held the skills back, if any.
 */
export const refreshSkills = appRuntime.fn(() =>
  Effect.gen(function* () {
    yield* (yield* LiveConnection).reconnectNow;
    const skills = yield* SkillList;
    const agents = yield* AgentList;
    const [held] = yield* Effect.all([skills.refresh, agents.refresh], {
      concurrency: 'unbounded',
    });
    return held;
  }),
);
