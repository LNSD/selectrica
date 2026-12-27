import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import { useStaleLists } from '../agents/saved-copy';
import { attentionText, workingText } from '../team/messages';
import { notLoadedYetText, tileLoadedText } from '../workspace/messages';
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
 * How many squads there are, then how many of them need a person, or else how many work; or the date of a stale copy.
 */
const tileState = (
  { isRead, ready, copy, now: agents }: SquadsShown,
  staleSince: number | undefined,
  now: number,
): TileState => {
  if (!isRead || ready === undefined) return 'unknown';
  if (copy === undefined)
    return { parts: [ready.refreshing ? loadingSquadsText : notLoadedYetText] };
  if (staleSince !== undefined) return { parts: [tileLoadedText(staleSince, now)] };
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

/**
 * Team home's way to the squads, with their state in one line. It reads what the Squads screen reads and asks for
 * nothing. The line stays empty while the workspace's own copies are read, never another's.
 */
export const SquadsButton = ({
  workspace,
  now,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly onPress: () => void;
}) => {
  const shown = useSquads(workspace);
  const stale = useStaleLists(shown.lists);
  return (
    <MenuTile
      symbol="squads"
      title={squadsTitle}
      state={tileState(shown, stale?.loadedAt, now)}
      onPress={onPress}
    />
  );
};
