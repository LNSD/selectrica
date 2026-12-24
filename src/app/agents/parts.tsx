import { useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Control } from '../../design/control';
import { DatedLine } from '../../design/dated-line';
import { radius, space } from '../../design/space';
import { type AgentStatus, agentStatus, StatusLabel } from '../../design/status';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
import type { Kept } from '../../services/agents';
import { NothingYet } from '../launch-screen';
import { refreshingText, unreadableItemText } from '../request-state/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { loadedText } from '../workspace/messages';
import {
  loadingAgentsText,
  noAgents,
  notLoadedText,
  refreshAgentsName,
  refreshLabel,
  summaryText,
} from './messages';
import { agentsView, refreshAgents, useSavedCopy } from './view';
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

/** One agent: its name, then its status as a symbol and a word. */
const AgentRow = ({ agent }: { readonly agent: Kept }) => {
  const { colors } = useTheme();
  const word = agentWord(agent);
  return (
    <View
      testID={`agent ${agent.name}`}
      style={[styles.row, { borderBottomColor: colors.separator }]}
    >
      <Text variant="headline">{agent.name}</Text>
      <StatusLabel status={word} />
    </View>
  );
};

/**
 * When the saved copy loaded, with "Refresh" at the end of the line as the one visible way to try again. Signed out, a
 * refresh would send nothing and the screen's own notice offers the way back, so the date stands alone.
 */
const SavedCopyLine = ({
  loadedAt,
  refreshing,
  onRefresh,
}: {
  readonly loadedAt: number;
  readonly refreshing: boolean;
  readonly onRefresh: (() => void) | undefined;
}) => (
  <View style={styles.dated}>
    <View style={styles.grow}>
      <DatedLine
        loadTime={loadedText(loadedAt, Date.now())}
        refreshing={refreshing}
        taskText={refreshingText}
      />
    </View>
    {onRefresh === undefined ? null : (
      <Control
        role="button"
        name={refreshAgentsName}
        onPress={onRefresh}
        busy={refreshing}
        radius={radius.control}
        style={styles.refresh}
      >
        <Text variant="label">{refreshLabel}</Text>
      </Control>
    )}
  </View>
);

/**
 * The chosen workspace's agents (prd-007, "Choose a workspace and read its agents" and "Refresh and recover"): the
 * saved copy at once, then the list as live updates keep it, a change arriving in its row with nothing else moving.
 * The date shows only once the list has stopped being current. Without a copy, loading, nothing loaded yet, a failed
 * load and an empty list each look different.
 */
export const AgentsSection = ({
  workspace,
  signedIn,
  onRefresh,
  onSignInAgain,
}: {
  /** The workspace the screen names; another's agents are never shown under it, not even while a switch lands. */
  readonly workspace: WorkspaceId;
  /** Whether a refresh can send anything. */
  readonly signedIn: boolean;
  /** The screen's one refresh, which decides what it reloads besides the agents. */
  readonly onRefresh: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const result = useAtomValue(agentsView);
  const view = AsyncResult.isSuccess(result) ? result.value : undefined;
  const ready = view?.status === 'ready' && view.workspace === workspace ? view : undefined;
  const savedCopy = useSavedCopy(ready);
  const lastTry = useAtomValue(refreshAgents);
  if (ready === undefined) return <NothingYet />;

  const held = <HeldNotice until={heldTap(lastTry, ready.failure)} />;

  const body = Option.match(ready.copy, {
    onNone: () => (
      <>
        <NotLoaded
          failure={ready.failure}
          loading={ready.refreshing}
          loadingText={loadingAgentsText}
          notLoadedText={notLoadedText}
          onTryAgain={onRefresh}
          onSignInAgain={onSignInAgain}
        />
        {held}
      </>
    ),
    onSome: (copy) => (
      <>
        {copy.agents.length === 0 ? null : (
          <Text variant="subhead">{summary(copy.agents.map(agentWord))}</Text>
        )}
        {savedCopy ? (
          <SavedCopyLine
            loadedAt={copy.loadedAt}
            refreshing={ready.refreshing}
            onRefresh={signedIn ? onRefresh : undefined}
          />
        ) : null}
        {held}
        {copy.agents.length === 0 && copy.unreadable === 0 ? (
          <View style={styles.empty}>
            <Text variant="headline">{noAgents.title}</Text>
            <Text color="textSecondary">{noAgents.body}</Text>
          </View>
        ) : (
          <View testID="agent-rows">
            {copy.agents.map((agent) => (
              <AgentRow key={agent.id} agent={agent} />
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
  dated: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  grow: { flex: 1 },
  refresh: { alignItems: 'flex-end' },
  row: { paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth },
  empty: { gap: space[1] },
  unreadable: { paddingVertical: space[3] },
});
