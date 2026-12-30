import type { AgentStatus } from '../../design/status';
import type { Kept } from '../../services/agents';

/** Whether the entry tells nothing of the agent's state, as a guest's reduced one, whose status is blank. */
export const tellsNoState = ({ status }: Kept) => status === '';

/** Whether the agent is known to have no computer to run on, so the server takes no message for it. */
export const cannotRun = (agent: Kept) => !agent.bound && !tellsNoState(agent);

/**
 * The agent's own word, before its tasks and its runtime are considered: what a screen shows or counts is `statusOf`,
 * which starts from it. By adr-004 decision 31's table and LNSD's answers to its open points, recorded on the
 * issue that built this list: the first rule that matches decides. Machine liveness comes before `status`. An idle
 * agent shows idle even with no liveness, as every entry an owner or admin reads; a machine lost under five minutes
 * ago shows offline; `offline` in `status`, which is not liveness, shows unknown; `blocked` and `error` show blocked
 * and failed.
 */
export const agentWord = (agent: Kept): AgentStatus => {
  const { status, availability, bound } = agent;
  if (tellsNoState(agent)) return 'unknown';
  if (availability === 'offline' || availability === 'unstable' || !bound) return 'offline';
  if (availability !== undefined && availability !== 'online') return 'unknown';
  switch (status) {
    case 'working':
      return 'working';
    case 'idle':
      return 'idle';
    case 'blocked':
      return 'blocked';
    case 'error':
      return 'failed';
    default:
      return 'unknown';
  }
};
