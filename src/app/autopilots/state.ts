import type { WorkspaceId } from '../../client/workspaces';
import type { TileState } from '../../design/menu-tile';
import { notAvailable } from './messages';
import { acrossDrop, inGroups } from './standing';
import { summaryLine } from './tile';
import { useAutopilotsOf } from './view';

/**
 * The autopilots in one line, what needs a person first, unknown until they have loaded. It reads what the list reads and
 * asks for nothing. `spare` is the line once the connection is lost, or is back, which the heading keeps room for.
 */
export const useAutopilotsState = (
  workspace: WorkspaceId,
): { readonly state: TileState; readonly spare?: TileState } => {
  const { refused, copy, readingOf } = useAutopilotsOf(workspace);
  if (refused) return { state: { parts: [notAvailable.tile] } };
  if (copy === undefined) return { state: 'unknown' };
  const reading = readingOf(copy);
  return { state: summaryLine(copy, reading), spare: summaryLine(copy, acrossDrop(reading)) };
};

/** How many autopilots need a person, by the list the phone holds: those its first group shows. */
export const useAutopilotsAttention = (workspace: WorkspaceId) => {
  const { refused, copy } = useAutopilotsOf(workspace);
  if (refused || copy === undefined) return 0;
  return inGroups(copy.autopilots).find(({ group }) => group === 'needs-you')?.items.length ?? 0;
};
