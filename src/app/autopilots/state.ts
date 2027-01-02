import type { WorkspaceId } from '../../client/workspaces';
import type { TileState } from '../../design/menu-tile';
import { notAvailable } from './messages';
import { inGroups } from './standing';
import { summaryLine } from './tile';
import { useAutopilotsOf } from './view';

/**
 * The autopilots in one line, what needs a person first, unknown until they have loaded. It reads what the list reads and
 * asks for nothing.
 */
export const useAutopilotsState = (workspace: WorkspaceId): TileState => {
  const { refused, copy, readingOf } = useAutopilotsOf(workspace);
  if (refused) return { parts: [notAvailable.tile] };
  return copy === undefined ? 'unknown' : summaryLine(copy, readingOf(copy));
};

/** How many autopilots need a person, by the list the phone holds: those its first group shows. */
export const useAutopilotsAttention = (workspace: WorkspaceId) => {
  const { refused, copy } = useAutopilotsOf(workspace);
  if (refused || copy === undefined) return 0;
  return inGroups(copy.autopilots).find(({ group }) => group === 'needs-you')?.items.length ?? 0;
};
