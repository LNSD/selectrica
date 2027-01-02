import type { WorkspaceId } from '../../client/workspaces';
import type { TileState } from '../../design/menu-tile';
import { groupsOf, teamLine } from './summary';
import { type TeamView, useTeam } from './view';

/**
 * The team in one line, what needs a person first, unknown while the workspace's own copies are read. The counts are those
 * of the lists the phone holds: Team says when those are saved copies.
 */
export const teamState = ({ isRead, team, loadedAt }: TeamView): TileState =>
  isRead && loadedAt !== undefined ? teamLine(team) : 'unknown';

/** How many agents need a person, by the lists the phone holds. */
export const useTeamAttention = (workspace: WorkspaceId) => {
  const { isRead, team } = useTeam(workspace);
  return isRead ? groupsOf(team).attention.length : 0;
};
