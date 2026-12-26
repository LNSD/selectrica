import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { computerState, StateLabel } from '../../design/computer-card';
import { space } from '../../design/space';
import { agentStatus, StatusLabel } from '../../design/status';
import { ComputerMark, SummaryGroup, SummaryNote, SummaryRow } from '../../design/summary';
import type { Computer } from '../../services/computers';
import { AgentAvatar } from '../agents/avatar';
import { loadingAgentsText, notLoadedText } from '../agents/messages';
import { lineOf } from '../agents/row';
import type { AgentNow } from '../agents/standing';
import { refreshAgents } from '../agents/view';
import { agentWord } from '../agents/word';
import { groupTitle } from '../agents/work-messages';
import { useClock } from '../clock';
import { type AgentsShown, agentsLine } from '../computers/card';
import { seenLineText } from '../computers/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { SavedDate } from '../request-state/saved-data';
import { openPrompt } from '../session';
import { loadedText } from '../workspace/messages';
import { allText, computersOfflineTitle, rowName } from './messages';
import { groupsOf, limits, nothingOf } from './summary';
import { type TeamView, useSettled } from './view';

/** An agent that needs a person or is at work, in the words of its row on the Agents list. */
const AgentItem = ({
  shown,
  now,
  last,
}: {
  readonly shown: AgentNow;
  readonly now: number;
  readonly last: boolean;
}) => {
  const navigation = useNavigation();
  const { agent, standing, saved } = shown;
  const word = agentWord(agent);
  const line = lineOf(shown, now);
  return (
    <SummaryRow
      name={rowName(agent.name, agentStatus[word].word, standing.group === 'attention', line)}
      title={agent.name}
      lead={<AgentAvatar agent={agent} size="row" />}
      state={<StatusLabel status={word} />}
      line={line && { ...line, kind: saved ? 'saved' : line.kind }}
      last={last}
      onPress={() => navigation.navigate('Agent', { agent: agent.id })}
    />
  );
};

/** A computer that is offline: when it was last seen, and what that holds back. */
const ComputerItem = ({
  computer,
  agents,
  now,
  last,
}: {
  readonly computer: Computer;
  readonly agents: AgentsShown;
  readonly now: number;
  readonly last: boolean;
}) => {
  const navigation = useNavigation();
  const seen = Option.map(computer.lastSeen, (at) => seenLineText(at, now));
  const text = [...Option.toArray(seen), agentsLine(computer, agents)].join(' · ');
  return (
    <SummaryRow
      name={rowName(computer.name, computerState.offline.word, false, { text })}
      title={computer.name}
      lead={<ComputerMark />}
      state={<StateLabel state="offline" />}
      line={{ kind: 'saved', text }}
      last={last}
      onPress={() => navigation.navigate('Runtime', { computer: computer.key })}
    />
  );
};

/** A group of the summary: its first items, and the way to all of them when there are more. Nothing when it is empty. */
const LimitedGroup = <A,>({
  title,
  items,
  limit,
  onAll,
  row,
}: {
  readonly title: string;
  readonly items: ReadonlyArray<A>;
  readonly limit: number;
  readonly onAll: () => void;
  /** Draws one item, `last` when no other follows it. */
  readonly row: (item: A, last: boolean) => ReactNode;
}) => {
  if (items.length === 0) return null;
  const listed = items.slice(0, limit);
  const all =
    items.length > listed.length ? { label: allText(items.length), onPress: onAll } : undefined;
  return (
    <SummaryGroup title={title} count={items.length} all={all}>
      {listed.map((item, index) => row(item, index === listed.length - 1))}
    </SummaryGroup>
  );
};

/** What is going on in the team: who needs a person, who is at work and which computers are offline, or that nothing is. */
export const Summary = ({ view, now }: { readonly view: TeamView; readonly now: number }) => {
  const navigation = useNavigation();
  const clock = useClock();
  const load = useAtomSet(refreshAgents);
  const lastTry = useAtomValue(refreshAgents);
  const prompt = useAtomSet(openPrompt);
  // The rows and their date hold still while the lists catch up; how the loads themselves go is told as it is now.
  const { team, stale, loadedAt, agents: agentsShown } = useSettled(view);
  const { agents, refreshing } = view;
  const { attention, working, offline } = groupsOf(team);
  const nothing = nothingOf(team);

  const agentRow = (shown: AgentNow, last: boolean) => (
    <AgentItem key={shown.agent.id} shown={shown} now={clock} last={last} />
  );
  return (
    <View testID="team-summary" style={styles.summary}>
      {loadedAt === undefined ? null : (
        <SavedDate stale={stale} loadTime={loadedText(loadedAt, now)} refreshing={refreshing} />
      )}
      {team.agents !== undefined || agents === undefined ? null : (
        <>
          <NotLoaded
            failure={agents.failure}
            loading={agents.refreshing}
            loadingText={loadingAgentsText}
            notLoadedText={notLoadedText}
            waiting="line"
            onTryAgain={() => load()}
            onSignInAgain={() => prompt()}
          />
          <HeldNotice until={heldTap(lastTry, agents.failure)} />
        </>
      )}
      {nothing === undefined ? null : (
        <SummaryNote
          kind={nothing.unsure ? 'unsure' : stale ? 'saved' : 'clear'}
          title={nothing.title}
          body={nothing.body}
        />
      )}
      <LimitedGroup
        title={groupTitle.attention}
        items={attention}
        limit={limits.attention}
        onAll={() => navigation.navigate('Agents', { group: 'attention' })}
        row={agentRow}
      />
      <LimitedGroup
        title={groupTitle.working}
        items={working}
        limit={limits.working}
        onAll={() => navigation.navigate('Agents', { group: 'working' })}
        row={agentRow}
      />
      <LimitedGroup
        title={computersOfflineTitle}
        items={offline}
        limit={limits.offline}
        onAll={() => navigation.navigate('Runtimes', { at: 'offline' })}
        row={(computer, last) => (
          <ComputerItem
            key={computer.key}
            computer={computer}
            agents={agentsShown ?? noAgentsYet}
            now={now}
            last={last}
          />
        )}
      />
    </View>
  );
};

/** The agents while the phone's own copy is still read. */
const noAgentsYet: AgentsShown = { copy: Option.none(), failure: Option.none() };

const styles = StyleSheet.create({
  summary: { gap: space[2] },
});
