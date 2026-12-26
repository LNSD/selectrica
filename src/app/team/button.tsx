import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile } from '../../design/menu-tile';
import { NothingYet } from '../launch-screen';
import { tileLoadedText } from '../workspace/messages';
import { teamTitle } from './messages';
import { teamLine } from './summary';
import { useTeam } from './view';

/**
 * Home's way to the team, with what needs a person in one line, or the date alone while a list behind it is a saved copy.
 * The line stays empty while the workspace's own copies are read, never another's. The launch screen waits for the agents
 * alone, so Home opens no later for the rest.
 */
export const TeamButton = ({
  workspace,
  now,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly onPress: () => void;
}) => {
  const { agents, isRead, team, stale, loadedAt } = useTeam(workspace);
  const state = () => {
    if (!isRead || loadedAt === undefined) return 'unknown';
    return stale ? ({ parts: [tileLoadedText(loadedAt, now)] } as const) : teamLine(team);
  };
  return (
    <>
      <MenuTile symbol="team" title={teamTitle} state={state()} onPress={onPress} />
      {agents === undefined ? <NothingYet /> : null}
    </>
  );
};
