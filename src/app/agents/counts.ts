import { type AgentStatus, agentStatus } from '../../design/status';
import type { WordCounts } from './messages';
import { type AgentNow, statusOf } from './standing';

/** How many of `agents` show each status, in the design system's order. */
export const wordCounts = (
  agents: ReadonlyArray<Pick<AgentNow, 'agent' | 'standing'>>,
): WordCounts => {
  const words = agents.map(statusOf);
  return (Object.keys(agentStatus) as Array<AgentStatus>).map(
    (status) => [agentStatus[status].word, words.filter((word) => word === status).length] as const,
  );
};
