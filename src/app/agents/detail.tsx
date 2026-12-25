import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { StackActions, type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { Failure } from '../../client/failure';
import { Button } from '../../design/button';
import { Chip, Chips } from '../../design/chip';
import { FactCard } from '../../design/fact-card';
import { TextAction } from '../../design/link';
import { Message } from '../../design/message';
import { Panel } from '../../design/panel';
import { space } from '../../design/space';
import { agentStatus, StatusLabel } from '../../design/status';
import { Text, textStyles } from '../../design/text';
import type { Kept } from '../../services/agents';
import { NothingYet } from '../launch-screen';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { openPrompt } from '../session';
import { SignedIn } from '../signed-in';
import { tryWorkspacesAgain, workspaceView } from '../workspace/view';
import { AgentAvatar } from './avatar';
import { factsOf, setupOf, startOf } from './details';
import {
  agentGoneText,
  agentUnreadableText,
  backToAgentsLabel,
  detailText,
  effortText,
  loadingAgentsText,
  notLoadedText,
} from './messages';
import { SavedCopyLine } from './saved-copy';
import { agentsView, refreshAgents } from './view';
import { agentWord, tellsNoState } from './word';

/**
 * One agent, to read only (adr-018): what the loaded list says of it, so it opens with no request and no wait, online or
 * offline, and follows the list while it is open.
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
  const agents = useAtomValue(agentsView);
  const choice = useAtomValue(workspaceView);
  const ready =
    AsyncResult.isSuccess(agents) && agents.value.status === 'ready' ? agents.value : undefined;
  const workspaces =
    AsyncResult.isSuccess(choice) && choice.value.status === 'ready' ? choice.value : undefined;
  const copy = ready === undefined ? undefined : Option.getOrUndefined(ready.copy);

  const listed = copy?.agents.find((agent) => agent.id === id);
  // The agent as last listed, so one that leaves the list while it is open is still named.
  const [last, setLast] = useState(listed);
  if (listed !== undefined && listed !== last) setLast(listed);
  const agent = listed ?? last;

  // The phone is still being read: the workspaces, or the copy of the chosen one's agents.
  const isChosen = Option.exists(workspaces?.snapshot ?? Option.none(), ({ chosen }) =>
    Option.isSome(chosen),
  );
  if (workspaces === undefined || (ready === undefined && isChosen)) return <NothingYet />;

  const content = () => {
    if (listed !== undefined) return <Details agent={listed} />;
    // Nothing to say of the agent yet: no list has loaded, or one that may name it still loads.
    if (ready === undefined) {
      if (Option.isNone(workspaces.snapshot))
        return <Loading of={workspaces} tryAgain={tryWorkspacesAgain} />;
    } else if (copy === undefined || (agent === undefined && ready.refreshing))
      return <Loading of={ready} tryAgain={refreshAgents} />;
    // Not in the list, or in no list: the account has no workspace any more.
    return <Gone unreadable={copy !== undefined && copy.unreadable > 0} />;
  };
  return (
    <ScrollView testID="agent-detail" contentContainerStyle={styles.page}>
      {notice}
      {agent === undefined ? null : <Header agent={agent} />}
      {ready === undefined || copy === undefined ? null : (
        <SavedCopyLine ready={ready} copy={copy} now={now} />
      )}
      {content()}
    </ScrollView>
  );
};

/** In place of an agent while the list it may be in, of agents or first of workspaces, loads or has failed to. */
const Loading = ({
  of,
  tryAgain,
}: {
  readonly of: { readonly failure: Option.Option<Failure>; readonly refreshing: boolean };
  readonly tryAgain: typeof refreshAgents | typeof tryWorkspacesAgain;
}) => {
  const load = useAtomSet(tryAgain);
  const lastTry = useAtomValue(tryAgain);
  const prompt = useAtomSet(openPrompt);
  return (
    <>
      <NotLoaded
        failure={of.failure}
        loading={of.refreshing}
        loadingText={loadingAgentsText}
        notLoadedText={notLoadedText}
        onTryAgain={() => load()}
        onSignInAgain={() => prompt()}
      />
      <HeldNotice until={heldTap(lastTry, of.failure)} />
    </>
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

/** What the list carries of an agent; anything it does not carry is left out. */
const Details = ({ agent }: { readonly agent: Kept }) => {
  const { skills, instructions } = agent;
  const { model, effort } = setupOf(agent);
  const description = (agent.description ?? '').trim();
  const facts = factsOf(agent);
  return (
    <>
      {model === undefined && effort === undefined ? null : (
        <Chips>
          {model === undefined ? null : <Chip kind="filled" label={model} />}
          {effort === undefined ? null : <Chip kind="filled" label={effortText(effort)} />}
        </Chips>
      )}
      {description === '' ? null : <Text>{description}</Text>}
      {facts.length === 0 ? null : (
        <Section title={detailText.about}>
          <FactCard facts={facts} />
        </Section>
      )}
      {skills === undefined ? null : (
        <Section title={detailText.skills} count={skills.length || undefined}>
          {skills.length === 0 ? (
            <Text color="textSecondary">{detailText.noSkills}</Text>
          ) : (
            <Chips>
              {skills.map((name, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: two skills can share a name
                <Chip key={index} kind="outlined" label={name} />
              ))}
            </Chips>
          )}
        </Section>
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

/** A part of the page under its heading, with how many it holds, if given, at the end of the line. */
const Section = ({
  title,
  count,
  children,
}: {
  readonly title: string;
  readonly count?: number | undefined;
  readonly children: ReactNode;
}) => (
  <View style={styles.section}>
    <View style={styles.title}>
      <Text variant="headline" role="heading" style={styles.text}>
        {title}
      </Text>
      {count === undefined ? null : (
        <Text variant="subhead" color="textSecondary">
          {count}
        </Text>
      )}
    </View>
    {children}
  </View>
);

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
  section: { gap: space[2], marginTop: space[2] },
  title: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
