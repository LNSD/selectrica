import { Option } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { ChoiceCard } from '../../design/choice-card';
import type { ComputerState } from '../../design/computer-card';
import type { ComputersView } from '../../services/computers';
import { useMayBeStale } from '../request-state/saved-data';
import { loadedText, notLoadedYetText } from '../workspace/messages';
import { offlineCount } from './counts';
import {
  launcherText,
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
): { readonly line: string; readonly mark?: ComputerState } =>
  Option.match(copy, {
    onNone: () => ({ line: refreshing ? loadingRuntimesText : notLoadedYetText }),
    onSome: ({ computers, unreadable, loadedAt }) => {
      if (savedCopy) return { line: loadedText(loadedAt, now) };
      if (computers.length === 0)
        return { line: unreadable > 0 ? unreadableRuntimesText : noRuntimesText };
      const offline = offlineCount(computers);
      const line = launcherText(computers.length, offline);
      return offline > 0 ? { line, mark: 'offline' } : { line };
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
  const { line, mark } =
    ready === undefined ? { line: undefined, mark: undefined } : stateLine(ready, stale, now);
  return (
    <ChoiceCard symbol="runtimes" title={runtimesTitle} line={line} mark={mark} onPress={onPress} />
  );
};
