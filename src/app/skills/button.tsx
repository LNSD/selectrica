import { Option } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTile, type TileState } from '../../design/menu-tile';
import type { SkillsView } from '../../services/skills';
import { useMayBeStale } from '../request-state/saved-data';
import { notLoadedYetText, tileLoadedText } from '../workspace/messages';
import {
  loadingSkillsText,
  noSkillsText,
  skillsText,
  skillsTitle,
  unreadableSkillsText,
} from './messages';
import { useSkillsOf } from './view';

/** What the Skills screen shows, in one line. A count shows only while the list is current. */
const stateLine = (
  { copy, refreshing }: Extract<SkillsView, { status: 'ready' }>,
  savedCopy: boolean,
  now: number,
): TileState =>
  Option.match(copy, {
    onNone: () => ({ parts: [refreshing ? loadingSkillsText : notLoadedYetText] }),
    onSome: ({ skills, unreadable, loadedAt }) => {
      if (savedCopy) return { parts: [tileLoadedText(loadedAt, now)] };
      if (skills.length > 0) return { parts: [skillsText(skills.length)] };
      return { parts: [unreadable > 0 ? unreadableSkillsText : noSkillsText] };
    },
  });

/**
 * Team home's way to the skills, with their state in one line. It reads what the Skills screen reads and asks for nothing.
 * The line stays empty while the workspace's own copy is read, never another's.
 */
export const SkillsButton = ({
  workspace,
  now,
  onPress,
}: {
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly onPress: () => void;
}) => {
  const { ready, savedCopy } = useSkillsOf(workspace);
  const stale = useMayBeStale(savedCopy);
  return (
    <MenuTile
      symbol="skills"
      title={skillsTitle}
      state={ready === undefined ? 'unknown' : stateLine(ready, stale, now)}
      onPress={onPress}
    />
  );
};
