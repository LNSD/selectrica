import { useAtomValue } from '@effect/atom-react';
import { Duration, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { StyleSheet, View } from 'react-native';
import { parameters } from '../../client/parameters';
import { useAnnounce } from '../../design/announce';
import { Waiting } from '../../design/busy';
import { DatedLine } from '../../design/dated-line';
import { RefreshButton } from '../../design/icon-button';
import { space } from '../../design/space';
import { type AgentStatus, agentStatus, StatusLabel } from '../../design/status';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
import type { Kept } from '../../services/agents';
import { refreshingText, unreadableItemText } from '../request-state/messages';
import { FailureNotice } from '../request-state/request-view';
import { loadedText } from '../workspace/messages';
import {
  agentName,
  loadingAgentsText,
  noAgents,
  notLoadedText,
  refreshAgentsName,
  staleTitle,
  summaryText,
} from './messages';
import { agentsView } from './view';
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

/** One agent: its name, then its status as a symbol and a word, read as one element. */
const AgentRow = ({ agent }: { readonly agent: Kept }) => {
  const { colors } = useTheme();
  const word = agentWord(agent);
  return (
    <View
      accessible
      accessibilityLabel={agentName(agent.name, agentStatus[word].word)}
      style={[styles.row, { borderBottomColor: colors.separator }]}
    >
      <Text variant="headline">{agent.name}</Text>
      <StatusLabel status={word} />
    </View>
  );
};

/**
 * The chosen workspace's agents (prd-007, "Choose a workspace and read its agents" and "Refresh and recover"): the
 * dated copy at once, with the refresh control beside its load time as the visible alternative to pulling. Without a
 * copy, loading, nothing loaded yet, a failed load and an empty list each look different. A failed refresh keeps the
 * rows and marks them as possibly out of date.
 */
export const AgentsSection = ({
  onRefresh,
  onSignInAgain,
}: {
  /** The screen's one refresh, which decides what it reloads besides the agents. */
  readonly onRefresh: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const result = useAtomValue(agentsView);
  const view = AsyncResult.isSuccess(result) ? result.value : undefined;
  const ready = view?.status === 'ready' ? view : undefined;
  const loading =
    ready !== undefined &&
    Option.isNone(ready.copy) &&
    Option.isNone(ready.failure) &&
    ready.refreshing;
  const refreshing = ready !== undefined && Option.isSome(ready.copy) && ready.refreshing;
  useAnnounce(
    loading ? loadingAgentsText : refreshing ? refreshingText : undefined,
    Duration.toMillis(parameters.announceDelay),
  );
  if (ready === undefined) return null;

  const body = Option.match(ready.copy, {
    onNone: () =>
      Option.match(ready.failure, {
        onSome: (failure) => (
          <FailureNotice failure={failure} onTryAgain={onRefresh} onSignInAgain={onSignInAgain} />
        ),
        onNone: () =>
          ready.refreshing ? (
            <Waiting mode="area" text={loadingAgentsText} />
          ) : (
            <Text color="textSecondary">{notLoadedText}</Text>
          ),
      }),
    onSome: (copy) => (
      <>
        {copy.agents.length === 0 ? null : (
          <Text variant="subhead">{summary(copy.agents.map(agentWord))}</Text>
        )}
        <View style={styles.dated}>
          <View style={styles.grow}>
            <DatedLine
              loadTime={loadedText(copy.loadedAt, Date.now())}
              refreshing={ready.refreshing}
              taskText={refreshingText}
            />
          </View>
          <RefreshButton
            name={refreshAgentsName}
            onPress={onRefresh}
            busy={ready.refreshing}
            taskText={refreshingText}
          />
        </View>
        {Option.match(ready.failure, {
          onNone: () => null,
          onSome: (failure) => (
            <FailureNotice
              failure={failure}
              onTryAgain={onRefresh}
              onSignInAgain={onSignInAgain}
              staleTitle={staleTitle}
            />
          ),
        })}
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
  row: { paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth },
  empty: { gap: space[1] },
  unreadable: { paddingVertical: space[3] },
});
