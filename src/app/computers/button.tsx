import { Option } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import type { ComputersView } from '../../services/computers';
import { notLoadedYetText } from '../workspace/messages';
import { offlineCount } from './counts';
import {
  launcherParts,
  loadingRuntimesText,
  noRuntimesText,
  runtimesTitle,
  unreadableRuntimesText,
} from './messages';
import { useComputersOf } from './view';

/**
 * What the Runtimes screen shows, in one line. The counts are those of the list the phone holds: the screen says when
 * that is a saved copy.
 */
const stateLine = ({ copy, refreshing }: Extract<ComputersView, { status: 'ready' }>) =>
  Option.match(copy, {
    onNone: (): TileState => ({ parts: [refreshing ? loadingRuntimesText : notLoadedYetText] }),
    onSome: ({ computers, unreadable }): TileState => {
      if (computers.length === 0)
        return { parts: [unreadable > 0 ? unreadableRuntimesText : noRuntimesText] };
      const offline = offlineCount(computers);
      const parts = launcherParts(computers.length, offline);
      return offline > 0 ? { parts, mark: 'offline' } : { parts };
    },
  });

/** The runtimes' state in one line, unknown while the workspace's own copy is read, never another's. */
export const useRuntimesState = (workspace: WorkspaceId): TileState => {
  const { ready } = useComputersOf(workspace);
  return ready === undefined ? 'unknown' : stateLine(ready);
};

/**
 * Team home's way to the runtimes, with their state. It reads what the Runtimes screen reads and asks for nothing.
 */
export const RuntimesButton = ({
  workspace,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly onPress: () => void;
}) => (
  <MenuTile
    symbol="runtimes"
    title={runtimesTitle}
    state={useRuntimesState(workspace)}
    onPress={onPress}
  />
);
