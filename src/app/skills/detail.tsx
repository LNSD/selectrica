import { useAtomValue } from '@effect/atom-react';
import { StackActions, type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option, Result } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { Chip, Chips } from '../../design/chip';
import { TextAction } from '../../design/link';
import { Message } from '../../design/message';
import { SkillHeading } from '../../design/skill-heading';
import { Text } from '../../design/text';
import type { SkillUse } from '../../services/skills';
import { AgentRow } from '../agents/row';
import { SavedCopyLine, shownList, shownTasks } from '../agents/saved-copy';
import { Section } from '../agents/section';
import { useWork, type WorkView } from '../agents/work-view';
import { useClock } from '../clock';
import { AgentsNotice } from '../computers/agents-notice';
import { useWorkspaceAgents, type WorkspaceAgents } from '../computers/view';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { ScreenScroll } from '../screen-scroll';
import { SignedIn } from '../signed-in';
import { underTeamViews, useUnder } from '../workspace/under';
import { tryWorkspacesAgain, workspaceView } from '../workspace/view';
import {
  backToSkillsLabel,
  detailText,
  headingLine,
  importedText,
  loadingSkillsText,
  notLoadedText,
  notUsedText,
  showAllAgentsText,
  skillGoneText,
  skillUnreadableText,
  turnedOffText,
  updatedText,
} from './messages';
import { usageOf } from './usage';
import { refreshSkills, useSkillsOf } from './view';

/**
 * One skill, to read only (prd-007, "Read what the skills are for"): what the loaded lists say of it, so it opens with no
 * request and no wait, online or offline, and follows them while it is open.
 */
export default function SkillDetail({ route }: StaticScreenProps<{ readonly skill: string }>) {
  return (
    <SignedIn>
      {({ notice, now }) => <Chosen skill={route.params.skill} notice={notice} now={now} />}
    </SignedIn>
  );
}

interface Shown {
  readonly skill: string;
  readonly notice: ReactNode;
  readonly now: number;
}

/** Waits for the phone to say which workspace is chosen, whose skill this is. */
const Chosen = (shown: Shown) => {
  useUnder(underTeamViews);
  const result = useAtomValue(workspaceView);
  if (!AsyncResult.isSuccess(result) || result.value.status !== 'ready') return <NothingYet />;
  const { snapshot, failure, refreshing } = result.value;
  if (Option.isNone(snapshot))
    return (
      <ScreenScroll>
        {shown.notice}
        <ListNotLoaded
          of={{ failure, refreshing }}
          tryAgain={tryWorkspacesAgain}
          loadingText={loadingSkillsText}
          notLoadedText={notLoadedText}
        />
      </ScreenScroll>
    );
  return Option.match(snapshot.value.chosen, {
    // The account has no workspace any more.
    onNone: () => (
      <ScreenScroll>
        {shown.notice}
        <Gone title={skillGoneText} />
      </ScreenScroll>
    ),
    onSome: ({ id }) => <Detail key={id} workspace={id} {...shown} />,
  });
};

const Detail = ({
  skill: id,
  workspace,
  notice,
  now,
}: Shown & { readonly workspace: WorkspaceId }) => {
  const list = useSkillsOf(workspace);
  const { ready } = list;
  const agents = useWorkspaceAgents(workspace);
  const work = useWork(workspace);
  const copy = ready === undefined ? undefined : Option.getOrUndefined(ready.copy);
  const skill = copy?.skills.find((listed) => listed.id === id);
  // Whether it was ever listed while open, so that one which leaves is not taken for one still to come.
  const [wasListed, setWasListed] = useState(skill !== undefined);
  if (skill !== undefined && !wasListed) setWasListed(true);
  if (ready === undefined || agents.ready === undefined || !work.isRead) return <NothingYet />;

  if (skill === undefined || copy === undefined)
    return (
      <ScreenScroll>
        {notice}
        {copy === undefined || (!wasListed && ready.refreshing) ? (
          <ListNotLoaded
            of={ready}
            tryAgain={refreshSkills}
            loadingText={loadingSkillsText}
            notLoadedText={notLoadedText}
          />
        ) : (
          <Gone title={copy.unreadable > 0 ? skillUnreadableText : skillGoneText} />
        )}
      </ScreenScroll>
    );

  const usage = usageOf(skill, copy.loadedAt, agents);
  const updated = Date.parse(skill.updated ?? '');
  const imported = importedText(skill.origin);
  const description = skill.description?.trim() ?? '';
  return (
    <ScreenScroll>
      {notice}
      <SkillHeading
        name={skill.name}
        line={headingLine(
          Result.match(usage, { onFailure: () => undefined, onSuccess: ({ on }) => on.length }),
        )}
      />
      <SavedCopyLine
        lists={[
          ...shownList(list),
          ...shownList(agents),
          ...(Option.isNone(agents.copy) ? [] : shownTasks(work.tasks)),
        ]}
        now={now}
      />
      {Number.isNaN(updated) && imported === undefined ? null : (
        <Chips>
          {Number.isNaN(updated) ? null : <Chip kind="filled" label={updatedText(updated, now)} />}
          {imported === undefined ? null : <Chip kind="filled" label={imported} />}
        </Chips>
      )}
      {description === '' ? null : <Description text={description} />}
      <UsedBy usage={usage} agents={agents} work={work} />
    </ScreenScroll>
  );
};

/** A description longer than `whole` lines shows its first `start`, and the rest once asked for. */
const descriptionLines = { whole: 6, start: 5 } as const;

const Description = ({ text }: { readonly text: string }) => {
  const [lines, setLines] = useState(0);
  const [all, setAll] = useState(false);
  const isLong = lines > descriptionLines.whole;
  const limit = isLong ? descriptionLines.start : descriptionLines.whole;
  return (
    <View>
      {/* Only a text with no limit tells how many lines it takes, at this width and text size. */}
      {all ? null : (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.measured}
        >
          <Text onTextLayout={({ nativeEvent }) => setLines(nativeEvent.lines.length)}>{text}</Text>
        </View>
      )}
      <Text numberOfLines={all ? undefined : limit}>{text}</Text>
      {isLong && !all ? (
        <TextAction label={detailText.showAll} onPress={() => setAll(true)} />
      ) : null}
    </View>
  );
};

/** More agents than `whole` show their first `start`, and the rest once asked for. */
const agentRows = { whole: 4, start: 3 } as const;

/** The agents that use the skill, each opening its own page, or why they are not known, then those that have it turned off. */
const UsedBy = ({
  usage,
  agents,
  work,
}: {
  readonly usage: Result.Result<SkillUse, string>;
  readonly agents: WorkspaceAgents;
  readonly work: WorkView;
}) => {
  const navigation = useNavigation();
  const now = useClock();
  const [all, setAll] = useState(false);
  if (Result.isFailure(usage))
    return (
      <Section title={detailText.usedBy}>
        <Text color="textSecondary">{usage.failure}</Text>
        <AgentsNotice agents={agents} />
      </Section>
    );
  const { on, off } = usage.success;
  const shown = all || on.length <= agentRows.whole ? on : on.slice(0, agentRows.start);
  return (
    <Section title={detailText.usedBy} aside={on.length || undefined}>
      {on.length === 0 ? (
        <Text color="textSecondary">{notUsedText}</Text>
      ) : (
        <View>
          {shown.map((agent, index) => (
            <AgentRow
              key={agent.id}
              shown={work.of(agent)}
              now={now}
              last={index === shown.length - 1}
              onPress={() => navigation.navigate('Agent', { agent: agent.id })}
            />
          ))}
        </View>
      )}
      {shown.length === on.length ? null : (
        <TextAction label={showAllAgentsText(on.length)} onPress={() => setAll(true)} />
      )}
      {off.length === 0 ? null : (
        <Text variant="subhead" color="textSecondary">
          {turnedOffText(off.map(({ name }) => name))}
        </Text>
      )}
    </Section>
  );
};

/** In place of a skill the list no longer has. The person goes back when they choose. */
const Gone = ({ title }: { readonly title: string }) => {
  const navigation = useNavigation();
  return (
    <View role="alert">
      <Message
        kind="notice"
        title={title}
        actions={
          <Button
            kind="secondary"
            label={backToSkillsLabel}
            onPress={() => navigation.dispatch(StackActions.popTo('Skills'))}
          />
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  // As wide as the text it measures, and never seen or laid out with it.
  measured: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
});
