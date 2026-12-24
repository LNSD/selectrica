import { type AgentStatus, agentStatus } from '../../design/status';
import type { Kept } from '../../services/agents';
import type { WordCounts } from './messages';
import { agentWord } from './word';

/** How many of `agents` show each status word, in the design system's order. */
export const wordCounts = (agents: ReadonlyArray<Kept>): WordCounts => {
  const words = agents.map(agentWord);
  return (Object.keys(agentStatus) as Array<AgentStatus>).map(
    (status) => [agentStatus[status].word, words.filter((word) => word === status).length] as const,
  );
};
