import type { WorkspaceId } from '../../client/workspaces';
import type { TileState } from '../../design/menu-tile';
import { tileLoadedText } from '../workspace/messages';
import { groupsOf, teamLine } from './summary';
import { useTeam } from './view';

/**
 * The team in one line, what needs a person first, or the date alone while a list behind it is a saved copy. Unknown while
 * the workspace's own copies are read, never another's. It reads what Team reads and asks for nothing.
 */
export const useTeamState = (workspace: WorkspaceId, now: number): TileState => {
  const { isRead, team, stale, loadedAt } = useTeam(workspace);
  if (!isRead || loadedAt === undefined) return 'unknown';
  return stale ? { parts: [tileLoadedText(loadedAt, now)] } : teamLine(team);
};

/** How many agents need a person, by the lists the phone holds. */
export const useTeamAttention = (workspace: WorkspaceId) => {
  const { isRead, team } = useTeam(workspace);
  return isRead ? groupsOf(team).attention.length : 0;
};
