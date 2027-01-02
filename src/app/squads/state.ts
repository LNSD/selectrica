import type { WorkspaceId } from '../../client/workspaces';
import type { TileState } from '../../design/menu-tile';
import { attentionText, workingText } from '../team/messages';
import { notLoadedYetText } from '../workspace/messages';
import { loadingSquadsText, noSquads, squadsText, unreadableSquadsText } from './messages';
import { tallyOf } from './now';
import { type SquadsShown, useSquads } from './view';

/**
 * How many squads there are, then how many of them need a person, or else how many work.
 */
const tileState = ({ isRead, ready, copy, now: agents }: SquadsShown): TileState => {
  if (!isRead || ready === undefined) return 'unknown';
  if (copy === undefined)
    return { parts: [ready.refreshing ? loadingSquadsText : notLoadedYetText], isToldBelow: true };
  const { squads, unreadable } = copy;
  if (squads.length === 0)
    return { parts: [unreadable > 0 ? unreadableSquadsText : noSquads.tile], isToldBelow: true };
  const tallies = squads.map((squad) => tallyOf(squad, copy, agents));
  const attention = tallies.filter((tally) => (tally?.attention ?? 0) > 0).length;
  if (attention > 0)
    return { parts: [squadsText(squads.length), attentionText(attention)], mark: 'attention' };
  const working = tallies.filter((tally) => (tally?.working ?? 0) > 0).length;
  return {
    parts: [squadsText(squads.length), ...(working > 0 ? [workingText(working)] : [])],
  };
};

/** The squads' state in one line, unknown while the workspace's own copies are read, never another's. */
export const useSquadsState = (workspace: WorkspaceId) => tileState(useSquads(workspace));
