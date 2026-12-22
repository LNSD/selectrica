import type { AgentStatus } from '../../design/status';
import type { Kept } from '../../services/agents';

/**
 * The word an agent shows, by adr-004 decision 31's table and LNSD's answers to its open points, recorded on the
 * issue that built this list: the first rule that matches decides. Machine liveness comes before `status`. An idle
 * agent shows idle even with no liveness, as every entry an owner or admin reads; a machine lost under five minutes
 * ago shows offline; `offline` in `status`, which is not liveness, shows unknown; `blocked` and `error` show blocked
 * and failed.
 */
export const agentWord = ({ status, availability, bound }: Kept): AgentStatus => {
  // A guest's entry carries nothing that tells its state.
  if (status === '') return 'unknown';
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
