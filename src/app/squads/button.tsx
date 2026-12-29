import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import { attentionText, workingText } from '../team/messages';
import { notLoadedYetText } from '../workspace/messages';
import {
  loadingSquadsText,
  noSquads,
  squadsText,
  squadsTitle,
  unreadableSquadsText,
} from './messages';
import { tallyOf } from './now';
import { type SquadsShown, useSquads } from './view';

/**
 * How many squads there are, then how many of them need a person, or else how many work.
 */
const tileState = ({ isRead, ready, copy, now: agents }: SquadsShown): TileState => {
  if (!isRead || ready === undefined) return 'unknown';
  if (copy === undefined)
    return { parts: [ready.refreshing ? loadingSquadsText : notLoadedYetText] };
  const { squads, unreadable } = copy;
  if (squads.length === 0)
    return { parts: [unreadable > 0 ? unreadableSquadsText : noSquads.tile] };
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

/**
 * Team home's way to the squads, with their state. It reads what the Squads screen reads and asks for nothing.
 */
export const SquadsButton = ({
  workspace,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly onPress: () => void;
}) => (
  <MenuTile
    symbol="squads"
    title={squadsTitle}
    state={useSquadsState(workspace)}
    onPress={onPress}
  />
);
