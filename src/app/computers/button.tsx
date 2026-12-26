import { Option } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import type { ComputersView } from '../../services/computers';
import { useMayBeStale } from '../request-state/saved-data';
import { notLoadedYetText, tileLoadedText } from '../workspace/messages';
import { offlineCount } from './counts';
import {
  launcherParts,
  loadingRuntimesText,
  noRuntimesText,
  runtimesTitle,
  unreadableRuntimesText,
} from './messages';
import { useComputersOf } from './view';

/** What the Runtimes screen shows, in one line. A count shows only while the list is current. */
const stateLine = (
  { copy, refreshing }: Extract<ComputersView, { status: 'ready' }>,
  savedCopy: boolean,
  now: number,
) =>
  Option.match(copy, {
    onNone: (): TileState => ({ parts: [refreshing ? loadingRuntimesText : notLoadedYetText] }),
    onSome: ({ computers, unreadable, loadedAt }): TileState => {
      if (savedCopy) return { parts: [tileLoadedText(loadedAt, now)] };
      if (computers.length === 0)
        return { parts: [unreadable > 0 ? unreadableRuntimesText : noRuntimesText] };
      const offline = offlineCount(computers);
      const parts = launcherParts(computers.length, offline);
      return offline > 0 ? { parts, mark: 'offline' } : { parts };
    },
  });

/**
 * Home's way to the runtimes, with their state in one line. It reads what the Runtimes screen reads and asks for nothing.
 * The line stays empty while the workspace's own copy is read, never another's. The launch screen does not wait for that
 * copy, so Home opens no later for it.
 */
export const RuntimesButton = ({
  workspace,
  now,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly onPress: () => void;
}) => {
  const { ready, savedCopy } = useComputersOf(workspace);
  const stale = useMayBeStale(savedCopy);
  return (
    <MenuTile
      symbol="runtimes"
      title={runtimesTitle}
      state={ready === undefined ? 'unknown' : stateLine(ready, stale, now)}
      onPress={onPress}
    />
  );
};
