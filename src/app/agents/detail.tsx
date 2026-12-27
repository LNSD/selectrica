import { useAtomValue } from '@effect/atom-react';
import { StackActions, type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { Chip, Chips } from '../../design/chip';
import { FactCard } from '../../design/fact-card';
import { TextAction } from '../../design/link';
import { Message } from '../../design/message';
import { Panel } from '../../design/panel';
import { RuntimeMark } from '../../design/runtime-mark';
import { space } from '../../design/space';
import { agentStatus, StatusLabel } from '../../design/status';
import { Text, textStyles } from '../../design/text';
import { startOf } from '../../design/text-start';
import type { Kept } from '../../services/agents';
import type { Place } from '../../services/workspace-list';
import { useClock } from '../clock';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { SignedIn } from '../signed-in';
import { useSkillsOf } from '../skills/view';
import { underTeamViews, useUnder } from '../workspace/under';
import { tryWorkspacesAgain, workspaceView } from '../workspace/view';
import { AgentAvatar } from './avatar';
import { factsOf, setupOf } from './details';
import {
  agentGoneText,
  agentUnreadableText,
  backToAgentsLabel,
  detailText,
  effortText,
  loadingAgentsText,
  notLoadedText,
} from './messages';
import { Now } from './now';
import { ownerName, useMembersOf } from './owner';
import { RecentWork } from './recent';
import { SavedCopyLine, shownList } from './saved-copy';
import { Section } from './section';
import { AgentSkills } from './skills';
import { agentsView, refreshAgents, useAgentsOf } from './view';
import { useWeekOf, WeekCard } from './week';
import { agentWord, tellsNoState } from './word';
import { noticeText } from './work-messages';
import { useWork, type WorkView } from './work-view';

/**
 * One agent, to read only (adr-018): what the loaded lists say of it, so it opens with no wait, online or offline, and
 * follows the lists while it is open. Its recent runs alone are asked for when it opens.
 */
export default function AgentDetail({ route }: StaticScreenProps<{ readonly agent: string }>) {
  return (
    <SignedIn>
      {({ notice, now }) => <Detail id={route.params.agent} notice={notice} now={now} />}
    </SignedIn>
  );
}

const Detail = ({
  id,
  notice,
  now,
}: {
  readonly id: string;
  readonly notice: ReactNode;
  readonly now: number;
}) => {
  useUnder(underTeamViews);
  const agents = useAtomValue(agentsView);
  const choice = useAtomValue(workspaceView);
  const ready =
    AsyncResult.isSuccess(agents) && agents.value.status === 'ready' ? agents.value : undefined;
  const workspaces =
    AsyncResult.isSuccess(choice) && choice.value.status === 'ready' ? choice.value : undefined;
  const copy = ready === undefined ? undefined : Option.getOrUndefined(ready.copy);

  const view = useWork(ready?.workspace);
  const { savedCopy } = useAgentsOf(ready?.workspace);
  const week = useWeekOf(ready?.workspace);
  const members = useMembersOf(ready?.workspace);
  const skillList = useSkillsOf(ready?.workspace);

  const listed = copy?.agents.find((agent) => agent.id === id);
  // The agent as last listed, so one that leaves the list while it is open is still named.
  const [last, setLast] = useState(listed);
  if (listed !== undefined && listed !== last) setLast(listed);
  const agent = listed ?? last;

  // The phone is still being read: the workspaces, or the copies of the chosen one's agents, and of what goes with them.
  const isChosen = Option.exists(workspaces?.snapshot ?? Option.none(), ({ chosen }) =>
    Option.isSome(chosen),
  );
  const isRead =
    view.isRead &&
    week.ready !== undefined &&
    members.ready !== undefined &&
    skillList.ready !== undefined;
  if (workspaces === undefined || (ready === undefined ? isChosen : !isRead)) return <NothingYet />;

  const content = () => {
    if (ready !== undefined && copy !== undefined && listed !== undefined)
      return (
        <Details
          agent={listed}
          view={view}
          place={ready}
          loadedAt={copy.loadedAt}
          skillList={skillList}
          owner={ownerName(
            listed,
            ready.owner.account,
            Option.flatMap(Option.fromUndefinedOr(members.ready), ({ copy }) => copy),
          )}
        />
      );
    // Nothing to say of the agent yet: no list has loaded, or one that may name it still loads.
    if (ready === undefined) {
      if (Option.isNone(workspaces.snapshot))
        return (
          <ListNotLoaded
            of={workspaces}
            tryAgain={tryWorkspacesAgain}
            loadingText={loadingAgentsText}
            notLoadedText={notLoadedText}
          />
        );
    } else if (copy === undefined || (agent === undefined && ready.refreshing))
      return (
        <ListNotLoaded
          of={ready}
          tryAgain={refreshAgents}
          loadingText={loadingAgentsText}
          notLoadedText={notLoadedText}
        />
      );
    // Not in the list, or in no list: the account has no workspace any more.
    return <Gone unreadable={copy !== undefined && copy.unreadable > 0} />;
  };
  return (
    <ScrollView testID="agent-detail" contentContainerStyle={styles.page}>
      {notice}
      {agent === undefined ? null : <Header agent={agent} />}
      {ready === undefined || copy === undefined ? null : (
        <SavedCopyLine
          lists={[
            { ready, savedCopy, loadedAt: copy.loadedAt },
            // What the skills are for comes from their own list, which the date then speaks for too.
            ...(listed?.skills?.length ? shownList(skillList) : []),
          ]}
          now={now}
        />
      )}
      {content()}
    </ScrollView>
  );
};

/** The avatar, the name and the status, which a screen reader meets as one heading. A guest is told no status. */
const Header = ({ agent }: { readonly agent: Kept }) => {
  const word = tellsNoState(agent) ? undefined : agentWord(agent);
  return (
    <View
      accessible
      role="heading"
      accessibilityLabel={
        word === undefined ? agent.name : `${agent.name}, ${agentStatus[word].word}`
      }
      style={styles.header}
    >
      <AgentAvatar agent={agent} size="detail" />
      <View style={[styles.text, styles.name]}>
        <Text variant="headline" style={textStyles.heading}>
          {agent.name}
        </Text>
        {word === undefined ? null : <StatusLabel status={word} />}
      </View>
    </View>
  );
};

/** What the lists carry of an agent; anything they do not carry is left out. */
const Details = ({
  agent,
  view,
  place,
  owner,
  loadedAt,
  skillList,
}: {
  readonly agent: Kept;
  readonly view: WorkView;
  readonly place: Place;
  /** The owner's name, when it is known. */
  readonly owner: string | undefined;
  /** When the agent's list loaded. */
  readonly loadedAt: number;
  readonly skillList: ReturnType<typeof useSkillsOf>;
}) => {
  const now = useClock();
  const { runtime, work, standing, saved } = view.of(agent);
  const { instructions } = agent;
  const { model, effort } = setupOf(agent);
  const description = (agent.description ?? '').trim();
  const tool = runtime?.seen?.tool;
  const kind = runtime?.seen?.kind;
  const facts = factsOf(agent, owner, runtime, view.computersSaved).map(
    ({ namesTool, ...fact }) => ({
      ...fact,
      mark: namesTool ? <RuntimeMark kind={kind} /> : undefined,
    }),
  );
  return (
    <>
      {tool === undefined && model === undefined && effort === undefined ? null : (
        <Chips>
          {tool === undefined ? null : (
            <Chip kind="filled" label={tool} mark={<RuntimeMark kind={kind} />} />
          )}
          {model === undefined ? null : <Chip kind="filled" label={model} />}
          {effort === undefined ? null : <Chip kind="filled" label={effortText(effort)} />}
        </Chips>
      )}
      {description === '' ? null : <Text>{description}</Text>}
      {standing.group === 'attention' ? (
        <Message kind="warning" {...noticeText(standing.reason, work, now, saved)} />
      ) : null}
      {view.tasks.refused || tellsNoState(agent) ? null : (
        <Now work={work} tasks={view.tasks} now={now} />
      )}
      {/* Nor is a guest, whose entry tells no state, told how the agent has been doing. */}
      {tellsNoState(agent) ? null : (
        <>
          <WeekCard workspace={place.workspace} agent={agent.id} now={now} />
          <RecentWork place={place} agent={agent.id} tasks={view.tasks.copy} now={now} />
        </>
      )}
      {facts.length === 0 ? null : (
        <Section title={detailText.about}>
          <FactCard facts={facts} />
        </Section>
      )}
      {agent.skills === undefined ? null : (
        <AgentSkills skills={agent.skills} loadedAt={loadedAt} list={skillList} />
      )}
      {instructions === undefined ? null : (
        <Section title={detailText.instructions}>
          {typeof instructions !== 'string' ? (
            <Text color="textSecondary">{detailText.leftOut}</Text>
          ) : instructions.trim() === '' ? (
            <Text color="textSecondary">{detailText.noInstructions}</Text>
          ) : (
            <Instructions text={instructions.trim()} />
          )}
        </Section>
      )}
    </>
  );
};

/** The first lines of the instructions, and the rest once asked for. */
const Instructions = ({ text }: { readonly text: string }) => {
  const [all, setAll] = useState(false);
  const start = all ? undefined : startOf(text);
  return (
    <>
      <Panel>
        <Text numberOfLines={start?.lines}>{start?.text ?? text}</Text>
      </Panel>
      {start === undefined ? null : (
        <TextAction label={detailText.showAll} onPress={() => setAll(true)} />
      )}
    </>
  );
};

/**
 * In place of the details of an agent the list no longer has. The person stays where they are and goes back when they
 * choose. A list with entries the app could not read cannot say that the agent is gone.
 */
const Gone = ({ unreadable }: { readonly unreadable: boolean }) => {
  const navigation = useNavigation();
  return (
    <View role="alert">
      <Message
        kind="notice"
        title={unreadable ? agentUnreadableText : agentGoneText}
        actions={
          <Button
            kind="secondary"
            label={backToAgentsLabel}
            onPress={() => navigation.dispatch(StackActions.popTo('Agents'))}
          />
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  page: { padding: space[4], gap: space[4] },
  // The avatar stays at the top beside a name of several lines.
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  text: { flex: 1 },
  name: { gap: space[1] },
});
