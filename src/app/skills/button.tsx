import { Option } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import type { SkillsView } from '../../services/skills';
import { notLoadedYetText } from '../workspace/messages';
import {
  loadingSkillsText,
  noSkillsText,
  skillsText,
  skillsTitle,
  unreadableSkillsText,
} from './messages';
import { useSkillsOf } from './view';

/**
 * What the Skills screen shows, in one line. The counts are those of the list the phone holds: the screen says when
 * that is a saved copy.
 */
const stateLine = ({ copy, refreshing }: Extract<SkillsView, { status: 'ready' }>): TileState =>
  Option.match(copy, {
    onNone: () => ({ parts: [refreshing ? loadingSkillsText : notLoadedYetText] }),
    onSome: ({ skills, unreadable }) => {
      if (skills.length > 0) return { parts: [skillsText(skills.length)] };
      return { parts: [unreadable > 0 ? unreadableSkillsText : noSkillsText] };
    },
  });

/** The skills' state in one line, unknown while the workspace's own copy is read, never another's. */
export const useSkillsState = (workspace: WorkspaceId): TileState => {
  const { ready } = useSkillsOf(workspace);
  return ready === undefined ? 'unknown' : stateLine(ready);
};

/**
 * Team home's way to the skills, with their state. It reads what the Skills screen reads and asks for nothing.
 */
export const SkillsButton = ({
  workspace,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly onPress: () => void;
}) => (
  <MenuTile
    symbol="skills"
    title={skillsTitle}
    state={useSkillsState(workspace)}
    onPress={onPress}
  />
);
