import { Option } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import type { AgentsView } from '../../services/agents';
import { NothingYet } from '../launch-screen';
import { notLoadedYetText } from '../workspace/messages';
import { wordCounts } from './counts';
import {
  agentsTitle,
  launcherParts,
  loadingAgentsText,
  noAgents,
  unreadableAgentsText,
} from './messages';
import { useAgentsOf } from './view';
import { useWork, type WorkView } from './work-view';

/**
 * What the Agents screen shows, in one line. The counts are those of the list the phone holds: the screen says when
 * that is a saved copy.
 */
const stateLine = (
  { copy, refreshing }: Extract<AgentsView, { status: 'ready' }>,
  { of }: WorkView,
) =>
  Option.match(copy, {
    onNone: (): TileState => ({ parts: [refreshing ? loadingAgentsText : notLoadedYetText] }),
    onSome: ({ agents, unreadable }): TileState => {
      if (agents.length > 0)
        return { parts: launcherParts(agents.length, wordCounts(agents.map(of))) };
      return { parts: [unreadable > 0 ? unreadableAgentsText : noAgents.title] };
    },
  });

/**
 * Team home's way to the agents, with their state in one line. It reads what the Agents screen reads and asks
 * for nothing. The line stays empty while the workspace's own copies are read, never another's.
 */
export const AgentsButton = ({
  workspace,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly onPress: () => void;
}) => {
  const { ready } = useAgentsOf(workspace);
  const work = useWork(workspace);
  const isRead = ready !== undefined && work.isRead;
  return (
    <>
      <MenuTile
        symbol="agents"
        title={agentsTitle}
        state={isRead ? stateLine(ready, work) : 'unknown'}
        onPress={onPress}
      />
      {isRead ? null : <NothingYet />}
    </>
  );
};
