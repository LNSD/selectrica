import { useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ComponentRef, useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import type { AgentId } from '../../client/agents';
import type { WorkspaceId } from '../../client/workspaces';
import { space } from '../../design/space';
import { type AgentStatus, agentStatus } from '../../design/status';
import { Text } from '../../design/text';
import { NothingYet } from '../launch-screen';
import { unreadableItemText } from '../request-state/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { loadingAgentsText, noAgents, notLoadedText, summaryText } from './messages';
import { AgentRow } from './row';
import { SavedCopyLine } from './saved-copy';
import { agentsView, refreshAgents } from './view';
import { agentWord } from './word';

/** The summary line: the count of each status word the rows show, in the design system's order. */
const summary = (words: ReadonlyArray<AgentStatus>) =>
  summaryText(
    words.length,
    (Object.keys(agentStatus) as Array<AgentStatus>).map(
      (status) =>
        [agentStatus[status].word, words.filter((word) => word === status).length] as const,
    ),
  );

/** The stack this section's screen is in: only a native stack says when its transition has ended. */
type Navigation = NativeStackNavigationProp<Pick<ReactNavigation.RootParamList, 'Agent'>>;
type Row = ComponentRef<typeof View>;

/**
 * Opens an agent's detail, and gives a screen reader's focus back to the row it was opened from once the screen has
 * returned.
 */
const useOpenAgent = () => {
  const navigation = useNavigation<Navigation>();
  const rows = useRef(new Map<AgentId, Row>());
  const opened = useRef<AgentId>(undefined);
  useEffect(
    () =>
      navigation.addListener('transitionEnd', ({ data }) => {
        if (data.closing || opened.current === undefined) return;
        const row = rows.current.get(opened.current);
        opened.current = undefined;
        if (row !== undefined) AccessibilityInfo.sendAccessibilityEvent(row, 'focus');
      }),
    [navigation],
  );
  return {
    open: (id: AgentId) => {
      opened.current = id;
      navigation.navigate('Agent', { agent: id });
    },
    rowRef: (id: AgentId) => (row: Row | null) => {
      if (row === null) rows.current.delete(id);
      else rows.current.set(id, row);
    },
  };
};

/**
 * The chosen workspace's agents (prd-007, "Choose a workspace and read its agents" and "Refresh and recover"): the
 * saved copy at once, then the list as live updates keep it, a change arriving in its row with nothing else moving.
 * The date shows only once the list has stopped being current, with nothing to press: the list catches up by itself.
 * Without a copy, loading, nothing loaded yet, a failed load and an empty list each look different.
 */
export const AgentsSection = ({
  workspace,
  now,
  onTryAgain,
  onSignInAgain,
}: {
  /** The workspace the screen names; another's agents are never shown under it, not even while a switch lands. */
  readonly workspace: WorkspaceId;
  readonly now: number;
  /** The next step of a first load that failed. */
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const result = useAtomValue(agentsView);
  const view = AsyncResult.isSuccess(result) ? result.value : undefined;
  const ready = view?.status === 'ready' && view.workspace === workspace ? view : undefined;
  const { open, rowRef } = useOpenAgent();
  const lastTry = useAtomValue(refreshAgents);
  if (ready === undefined) return <NothingYet />;

  const body = Option.match(ready.copy, {
    onNone: () => (
      <>
        <NotLoaded
          failure={ready.failure}
          loading={ready.refreshing}
          loadingText={loadingAgentsText}
          notLoadedText={notLoadedText}
          onTryAgain={onTryAgain}
          onSignInAgain={onSignInAgain}
        />
        <HeldNotice until={heldTap(lastTry, ready.failure)} />
      </>
    ),
    onSome: (copy) => (
      <>
        {copy.agents.length === 0 ? null : (
          <Text variant="subhead">{summary(copy.agents.map(agentWord))}</Text>
        )}
        <SavedCopyLine ready={ready} copy={copy} now={now} />
        {copy.agents.length === 0 && copy.unreadable === 0 ? (
          <View style={styles.empty}>
            <Text variant="headline">{noAgents.title}</Text>
            <Text color="textSecondary">{noAgents.body}</Text>
          </View>
        ) : (
          <View testID="agent-rows">
            {copy.agents.map((agent) => (
              <AgentRow
                key={agent.id}
                ref={rowRef(agent.id)}
                agent={agent}
                onPress={() => open(agent.id)}
              />
            ))}
            {Array.from({ length: copy.unreadable }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
              <Text key={index} style={styles.unreadable}>
                {unreadableItemText}
              </Text>
            ))}
          </View>
        )}
      </>
    ),
  });

  return <View style={styles.section}>{body}</View>;
};

const styles = StyleSheet.create({
  section: { gap: space[3] },
  empty: { gap: space[1] },
  unreadable: { paddingVertical: space[3] },
});
