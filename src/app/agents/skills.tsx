import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import type { SkillId } from '../../client/skills';
import { TextAction } from '../../design/link';
import { type SkillRow, SkillRows } from '../../design/skill-rows';
import { Text } from '../../design/text';
import type { KeptAgentSkill } from '../../services/agents';
import { shortDescription } from '../skills/messages';
import {
  detailText,
  showAllSkillsText,
  skillClosedText,
  skillCountText,
  skillOffText,
} from './messages';
import { Section } from './section';
import { type SkillStanding, type SkillsRead, standingOfSkill } from './skill-standing';

/** More skills than `whole` show their first `start`, and the rest once asked for. */
const skillRows = { whole: 6, start: 5 } as const;

/**
 * An agent's skills, to read only: what each is for, from the workspace's skills, and the way to its page. Those the
 * agent has turned off come last.
 */
export const AgentSkills = ({
  skills,
  loadedAt,
  list,
}: {
  readonly skills: ReadonlyArray<KeptAgentSkill>;
  /** When the agent they are of was loaded. */
  readonly loadedAt: number;
  readonly list: SkillsRead;
}) => {
  const navigation = useNavigation();
  const [all, setAll] = useState(false);
  const on = skills.filter(({ enabled }) => enabled);
  const off = skills.filter(({ enabled }) => !enabled);
  const ordered = [...on, ...off];
  const shown =
    all || ordered.length <= skillRows.whole ? ordered : ordered.slice(0, skillRows.start);
  const open = (skill: SkillId) => navigation.navigate('Skill', { skill });
  return (
    <Section title={detailText.skills} aside={skillCountText(on.length, off.length)}>
      {ordered.length === 0 ? (
        <Text color="textSecondary">{detailText.noSkills}</Text>
      ) : (
        <SkillRows
          rows={shown.map((skill) => ({
            name: skill.name,
            state: rowState(standingOfSkill(skill, loadedAt, list), open),
            note: skill.enabled ? undefined : skillOffText,
          }))}
        />
      )}
      {shown.length === ordered.length ? null : (
        <TextAction label={showAllSkillsText(ordered.length)} onPress={() => setAll(true)} />
      )}
    </Section>
  );
};

const rowState = (standing: SkillStanding, open: (skill: SkillId) => void): SkillRow['state'] => {
  switch (standing.kind) {
    case 'opens':
      return {
        kind: 'opens',
        description: shortDescription(standing.skill.description),
        onPress: () => open(standing.skill.id),
      };
    case 'unknown':
      return { kind: 'unknown' };
    default:
      return { kind: 'closed', reason: skillClosedText[standing.kind] };
  }
};
