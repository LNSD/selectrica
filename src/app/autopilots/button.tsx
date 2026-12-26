import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile } from '../../design/menu-tile';
import { autoTitle, notAvailable } from './messages';
import { tileLine } from './tile';
import { useAutopilotsOf } from './view';

/**
 * Home's way to the autopilots, with what needs a person in one line. It reads what the list reads and asks for
 * nothing. The line stays empty until they have loaded.
 */
export const AutoButton = ({
  workspace,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly onPress: () => void;
}) => {
  const { refused, copy, readingOf } = useAutopilotsOf(workspace);
  const state = () => {
    if (refused) return { parts: [notAvailable.tile] } as const;
    return copy === undefined ? 'unknown' : tileLine(copy, readingOf(copy));
  };
  return <MenuTile symbol="autopilots" title={autoTitle} state={state()} onPress={onPress} />;
};
