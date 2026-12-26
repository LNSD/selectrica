import { Option } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import type { AgentsView } from '../../services/agents';
import { NothingYet } from '../launch-screen';
import { useMayBeStale } from '../request-state/saved-data';
import { notLoadedYetText, tileLoadedText } from '../workspace/messages';
import { wordCounts } from './counts';
import {
  agentsTitle,
  launcherParts,
  loadingAgentsText,
  noAgents,
  unreadableAgentsText,
} from './messages';
import { useAgentsOf } from './view';

/** What the Agents screen shows, in one line. A count shows only while the list is current. */
const stateLine = (
  { copy, refreshing }: Extract<AgentsView, { status: 'ready' }>,
  savedCopy: boolean,
  now: number,
) =>
  Option.match(copy, {
    onNone: (): TileState => ({ parts: [refreshing ? loadingAgentsText : notLoadedYetText] }),
    onSome: ({ agents, unreadable, loadedAt }): TileState => {
      if (savedCopy) return { parts: [tileLoadedText(loadedAt, now)] };
      if (agents.length > 0) return { parts: launcherParts(agents.length, wordCounts(agents)) };
      return { parts: [unreadable > 0 ? unreadableAgentsText : noAgents.title] };
    },
  });

/**
 * Team home's way to the agents, with their state in one line. It reads what the Agents screen reads and asks for nothing. The
 * line stays empty while the workspace's own copy is read, never another's.
 */
export const AgentsButton = ({
  workspace,
  now,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly onPress: () => void;
}) => {
  const { ready, savedCopy } = useAgentsOf(workspace);
  const stale = useMayBeStale(savedCopy);
  return (
    <>
      <MenuTile
        symbol="agents"
        title={agentsTitle}
        state={ready === undefined ? 'unknown' : stateLine(ready, stale, now)}
        onPress={onPress}
      />
      {ready === undefined ? <NothingYet /> : null}
    </>
  );
};
