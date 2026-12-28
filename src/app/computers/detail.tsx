import { useAtomValue } from '@effect/atom-react';
import { StackActions, type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option, Result } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { AccountId } from '../../client/account';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { StateLabel, type ToolState, toolState } from '../../design/computer-card';
import { ComputerStatus } from '../../design/computer-status';
import { EntryRows } from '../../design/entry-rows';
import { FactTile, FactTiles } from '../../design/fact-tile';
import { Message } from '../../design/message';
import { RuntimeMark } from '../../design/runtime-mark';
import { space } from '../../design/space';
import { agentStatus, StatusLabel } from '../../design/status';
import { Text, textStyles } from '../../design/text';
import { type Computer, shortVersion, type Tool } from '../../services/computers';
import { AgentAvatar } from '../agents/avatar';
import { type AgentNow, statusOf } from '../agents/standing';
import { useWork, type WorkView } from '../agents/work-view';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { ScreenScroll } from '../screen-scroll';
import { SignedIn, type SignedInShown } from '../signed-in';
import { underTeamViews, useUnder } from '../workspace/under';
import { tryWorkspacesAgain, workspaceView } from '../workspace/view';
import { AgentsNotice } from './agents-notice';
import { agentsHere, ownerOf } from './card';
import {
  agentsHereText,
  backToRuntimesLabel,
  computerUnreadableText,
  detailText,
  goneText,
  lastSeenOnText,
  loadingRuntimesText,
  notLoadedText,
} from './messages';
import { ComputersDate } from './saved-date';
import { refreshComputers, useComputersOf, useWorkspaceAgents, type WorkspaceAgents } from './view';

/**
 * One computer, to read only (prd-007, "See which computers are up"): what the loaded lists say of it, so it opens with
 * no request and no wait, online or offline, and follows them while it is open. `computer` is its key, which stays the
 * same when its name or its tools change.
 */
export default function RuntimeDetail({ route }: StaticScreenProps<{ readonly computer: string }>) {
  return <SignedIn>{(shown) => <Chosen computer={route.params.computer} {...shown} />}</SignedIn>;
}

type Shown = Pick<SignedInShown, 'account' | 'notice' | 'now'> & { readonly computer: string };

/** Waits for the phone to say which workspace is chosen, whose computer this is. */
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
          loadingText={loadingRuntimesText}
          notLoadedText={notLoadedText}
        />
      </ScreenScroll>
    );
  return Option.match(snapshot.value.chosen, {
    // The account has no workspace any more.
    onNone: () => (
      <ScreenScroll>
        {shown.notice}
        <Gone title={goneText()} />
      </ScreenScroll>
    ),
    onSome: ({ id }) => <Detail key={id} workspace={id} {...shown} />,
  });
};

const Detail = ({
  computer: key,
  workspace,
  account,
  notice,
  now,
}: Shown & { readonly workspace: WorkspaceId }) => {
  const { ready, savedCopy } = useComputersOf(workspace);
  const agents = useWorkspaceAgents(workspace);
  const work = useWork(workspace);
  const copy = ready === undefined ? undefined : Option.getOrUndefined(ready.copy);
  const computer = copy?.computers.find((listed) => listed.key === key);
  // Its name as last listed, so one that leaves the list while it is open is still named.
  const [lastName, setLastName] = useState(computer?.name);
  if (computer !== undefined && computer.name !== lastName) setLastName(computer.name);
  const [stateTop, setStateTop] = useState(0);
  const [pastState, setPastState] = useState(false);
  if (ready === undefined || !work.isRead) return <NothingYet />;

  if (computer === undefined || copy === undefined) {
    const mayCome = copy === undefined || (lastName === undefined && ready.refreshing);
    return (
      <ScreenScroll>
        {notice}
        {mayCome ? (
          <ListNotLoaded
            of={ready}
            tryAgain={refreshComputers}
            loadingText={loadingRuntimesText}
            notLoadedText={notLoadedText}
          />
        ) : (
          <Gone title={copy.unreadable > 0 ? computerUnreadableText : goneText(lastName)} />
        )}
      </ScreenScroll>
    );
  }
  return (
    <ScreenScroll
      // What is being read stays put when the state card above it changes height. At the top that is the card itself.
      maintainVisibleContentPosition={{ minIndexForVisible: pastState ? 1 : 0 }}
      // Past it once a line of the state's word has gone by, wherever a notice or the date put the card.
      onScroll={({ nativeEvent }) =>
        setPastState(nativeEvent.contentOffset.y > stateTop + textStyles.title.lineHeight)
      }
    >
      {/* One view for all above the tools, whatever of it shows, so the parts below keep their places. */}
      <View style={styles.top}>
        {notice}
        <ComputersDate
          loadedAt={copy.loadedAt}
          savedCopy={savedCopy}
          refreshing={ready.refreshing}
          agents={agents}
          now={now}
        />
        <View onLayout={({ nativeEvent }) => setStateTop(nativeEvent.layout.y)}>
          <State computer={computer} agents={agents} now={now} />
        </View>
      </View>
      <Section title={detailText.tools}>
        <EntryRows entries={computer.tools.map(toolEntry)} />
      </Section>
      <Facts computer={computer} account={account.id} />
      <AgentsHere computer={computer} agents={agents} work={work} />
    </ScreenScroll>
  );
};

const State = ({
  computer,
  agents,
  now,
}: {
  readonly computer: Computer;
  readonly agents: WorkspaceAgents;
  readonly now: number;
}) => {
  const { name, online, lastSeen } = computer;
  if (online) return <ComputerStatus state="online" name={name} />;
  const holdsBack = Result.match(agentsHere(computer, agents), {
    onFailure: () => false,
    onSuccess: (here) => here.length > 0,
  });
  return (
    <ComputerStatus
      state="offline"
      name={name}
      seen={Option.getOrUndefined(Option.map(lastSeen, (at) => lastSeenOnText(at, now)))}
      effect={holdsBack ? { title: detailText.heldBack, body: detailText.heldBackBody } : undefined}
    />
  );
};

const stateOf = ({ status }: Tool): ToolState =>
  status === 'online' || status === 'offline' ? status : 'unknown';

const toolEntry = (tool: Tool) => {
  const { id, name } = tool;
  const state = stateOf(tool);
  const version = Option.getOrUndefined(Option.map(tool.version, shortVersion));
  return {
    id,
    label: [name, version, toolState[state].word].filter((part) => part !== undefined).join(', '),
    leading: <RuntimeMark kind={Option.getOrUndefined(tool.kind)} size="row" />,
    title: name,
    below:
      version === undefined ? null : (
        <Text variant="footnote" color="textSecondary">
          {version}
        </Text>
      ),
    aside: <StateLabel state={state} />,
  };
};

/** The Multica version and the owner, each only when the app can say it. */
const Facts = ({
  computer,
  account,
}: {
  readonly computer: Computer;
  readonly account: AccountId;
}) => {
  const multica = Option.getOrUndefined(computer.multica);
  const owner = ownerOf(computer, account);
  if (multica === undefined && owner === undefined) return null;
  return (
    <FactTiles>
      {multica === undefined ? null : (
        <FactTile about="version" label={detailText.multica} value={multica} />
      )}
      {owner === undefined ? null : (
        <FactTile about="owner" label={detailText.owner} value={owner} />
      )}
    </FactTiles>
  );
};

/** The agents on the computer, each opening its own page, or why they are not known. */
const AgentsHere = ({
  computer,
  agents,
  work,
}: {
  readonly computer: Computer;
  readonly agents: WorkspaceAgents;
  readonly work: WorkView;
}) => {
  const navigation = useNavigation();
  return Result.match(agentsHere(computer, agents), {
    onFailure: (why) => (
      <Section title={why}>
        <AgentsNotice agents={agents} />
      </Section>
    ),
    onSuccess: (here) => (
      <Section title={agentsHereText(here.length)}>
        {here.length === 0 ? null : (
          <EntryRows
            entries={here.map((agent) => ({
              ...agentEntry(work.of(agent), computer),
              onPress: () => navigation.navigate('Agent', { agent: agent.id }),
            }))}
          />
        )}
      </Section>
    ),
  });
};

const agentEntry = (shown: AgentNow, { online, tools }: Computer) => {
  const { agent } = shown;
  const { id, name, runtime } = agent;
  // An offline computer says above them that none can start. Nothing else would: the server tells an owner nothing of
  // the machine with the agent.
  const status = online ? statusOf(shown) : undefined;
  const tool = tools.find((on) => on.id === runtime)?.name;
  return {
    id,
    label: [name, status && agentStatus[status].word, tool]
      .filter((part) => part !== undefined)
      .join(', '),
    leading: <AgentAvatar agent={agent} size="row" />,
    title: name,
    below: status && <StatusLabel status={status} />,
    aside: (
      <Text variant="footnote" color="textSecondary">
        {tool}
      </Text>
    ),
  };
};

const Section = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <View style={styles.section}>
    <Text variant="subhead" color="textSecondary" role="heading">
      {title}
    </Text>
    {children}
  </View>
);

/** In place of a computer the list no longer has. The person goes back when they choose. */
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
            label={backToRuntimesLabel}
            onPress={() => navigation.dispatch(StackActions.popTo('Runtimes'))}
          />
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  top: { gap: space[4] },
  section: { gap: space[2] },
});
