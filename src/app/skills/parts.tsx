import { useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option, Result } from 'effect';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { SkillCard, type SkillCardProps } from '../../design/skill-card';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { KeptSkill } from '../../services/skills';
import { AgentAvatar } from '../agents/avatar';
import { SavedCopyLine, shownList } from '../agents/saved-copy';
import { AgentsNotice } from '../computers/agents-notice';
import { agentsFailedText } from '../computers/messages';
import { useWorkspaceAgents, type WorkspaceAgents } from '../computers/view';
import { NothingYet } from '../launch-screen';
import { unreadableItemText } from '../request-state/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { loadingSkillsText, noSkills, notLoadedText, notUsedText } from './messages';
import { usageOf } from './usage';
import { refreshSkills, useSkillsOf } from './view';

/** How many of a skill's agents its card names. */
const named = 2;

/**
 * The chosen workspace's skills, a card for each in the server's order. The saved copy shows at once, then the list as
 * live updates keep it. The agents on the cards come from their own list, with no request for them.
 */
export const SkillsSection = ({
  workspace,
  now,
  onTryAgain,
  onSignInAgain,
}: {
  /** The workspace the screen names; another's skills are never shown under it, not even while a switch lands. */
  readonly workspace: WorkspaceId;
  readonly now: number;
  /** The next step of a first load that failed. */
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const list = useSkillsOf(workspace);
  const { ready } = list;
  const agents = useWorkspaceAgents(workspace);
  const navigation = useNavigation();
  const lastTry = useAtomValue(refreshSkills);
  if (ready === undefined || agents.ready === undefined) return <NothingYet />;

  const body = Option.match(ready.copy, {
    onNone: () => (
      <>
        <NotLoaded
          failure={ready.failure}
          loading={ready.refreshing}
          loadingText={loadingSkillsText}
          notLoadedText={notLoadedText}
          onTryAgain={onTryAgain}
          onSignInAgain={onSignInAgain}
        />
        <HeldNotice until={heldTap(lastTry, ready.failure)} />
      </>
    ),
    onSome: ({ skills, unreadable, loadedAt }) => (
      <>
        <SavedCopyLine lists={[...shownList(list), ...shownList(agents)]} now={now} />
        {skills.length === 0 ? null : <AgentsNotice agents={agents} title={agentsFailedText} />}
        {skills.length === 0 && unreadable === 0 ? (
          <View style={styles.empty}>
            <Text variant="headline">{noSkills.title}</Text>
            <Text color="textSecondary">{noSkills.body}</Text>
          </View>
        ) : null}
        {skills.map((skill) => (
          <SkillCard
            key={skill.id}
            name={skill.name}
            // On two lines, a line break of its own would waste one.
            description={skill.description?.replace(/\s+/g, ' ').trim() || undefined}
            usedBy={usedBy(skill, loadedAt, agents)}
            onPress={() => navigation.navigate('Skill', { skill: skill.id })}
          />
        ))}
        {Array.from({ length: unreadable }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
          <Text key={index}>{unreadableItemText}</Text>
        ))}
      </>
    ),
  });

  return <View style={styles.section}>{body}</View>;
};

const usedBy = (
  skill: KeptSkill,
  loadedAt: number,
  agents: WorkspaceAgents,
): SkillCardProps['usedBy'] =>
  Result.match(usageOf(skill, loadedAt, agents), {
    onFailure: (why) => why,
    onSuccess: ({ on }) =>
      on.length === 0
        ? notUsedText
        : {
            agents: on.slice(0, named).map((agent) => ({
              id: agent.id,
              name: agent.name,
              picture: <AgentAvatar agent={agent} size="line" />,
            })),
            more: Math.max(0, on.length - named),
          },
  });

const styles = StyleSheet.create({
  section: { gap: space[3] },
  empty: { gap: space[1] },
});
