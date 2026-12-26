import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Effect, Option, Stream } from 'effect';
import { StyleSheet, View } from 'react-native';
import type { AgentId } from '../../client/agents';
import { LiveConnection } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { DayBars, DayBarsLoading } from '../../design/day-bars';
import { Panel } from '../../design/panel';
import { PlaceholderBar } from '../../design/placeholder-bar';
import { space } from '../../design/space';
import { Text, textStyles } from '../../design/text';
import { appRuntime } from '../../runtime/runtime';
import { WeekList, weekOf } from '../../services/week';
import { makeListHook } from '../request-state/list-view';
import { PartNotLoaded } from '../request-state/part-not-loaded';
import { isRefused } from '../request-state/refusal';
import { heldTap } from '../request-state/request-view';
import { useMayBeStale } from '../request-state/saved-data';
import { openPrompt } from '../session';
import { barsSpoken, runsThisWeek, weekLine, weekText } from './run-messages';
import { savedText } from './work-messages';

const weekView = appRuntime.atom(Stream.unwrap(Effect.map(WeekList, ({ view }) => view)));

/** The week of the agents of the workspace a screen names, and whether it is a saved copy. */
export const useWeekOf = makeListHook(weekView);

/** Loads the week of the workspace's agents again, and nothing else, as `refreshTasks` does the tasks. */
const refreshWeek = appRuntime.fn(() =>
  Effect.gen(function* () {
    yield* (yield* LiveConnection).reconnectNow;
    return yield* (yield* WeekList).refresh;
  }),
);

/**
 * How an agent's last seven days went. It loads, fails and is tried again by itself, whatever the rest of the page does,
 * and is left out for a person the server does not tell.
 */
export const WeekCard = ({
  workspace,
  agent,
  now,
}: {
  readonly workspace: WorkspaceId;
  readonly agent: AgentId;
  readonly now: number;
}) => {
  const { ready, savedCopy } = useWeekOf(workspace);
  const load = useAtomSet(refreshWeek);
  const lastTry = useAtomValue(refreshWeek);
  const prompt = useAtomSet(openPrompt);
  const mayBeStale = useMayBeStale(savedCopy);
  if (ready === undefined || isRefused(ready.failure)) return null;
  if (Option.isNone(ready.copy))
    return (
      <PartNotLoaded
        failure={ready.failure}
        loading={ready.refreshing}
        placeholder={<WeekLoading />}
        texts={weekText}
        heldUntil={heldTap(lastTry, ready.failure)}
        onTryAgain={() => load()}
        onSignInAgain={() => prompt()}
      />
    );
  const copy = ready.copy.value;
  if (copy.unreadable > 0) return <Text color="textSecondary">{weekText.unreadable}</Text>;
  const saved = mayBeStale || ready.refreshing;
  // A saved week ends on the day it was saved: the days since are not known to have had no run.
  const week = weekOf(copy, agent, saved ? copy.loadedAt : now);
  const line = weekLine(week);
  return (
    <Panel style={styles.card}>
      <View style={styles.words}>
        {week.total === 0 ? (
          <Text variant="subhead">{weekText.none}</Text>
        ) : (
          <Text variant="subhead" color="textSecondary">
            <Text style={textStyles.title}>{week.total}</Text> {runsThisWeek(week.total)}
          </Text>
        )}
        {line === '' ? null : <Text variant="subhead">{line}</Text>}
        {saved ? (
          <Text variant="footnote" color="textSecondary">
            {savedText(copy.loadedAt, now)}
          </Text>
        ) : null}
      </View>
      {week.total === 0 ? null : (
        <DayBars days={week.days} caption={weekText.lastDays} spoken={barsSpoken(week.days)} />
      )}
    </Panel>
  );
};

/** The card while its numbers load, as large as it is with them. */
const WeekLoading = () => (
  <Panel style={styles.card}>
    <View style={styles.words}>
      <PlaceholderBar width="40%" variant="title" />
      <PlaceholderBar width="80%" variant="subhead" />
    </View>
    <DayBarsLoading count={7} caption={weekText.lastDays} taskText={weekText.loading} />
  </Panel>
);

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[4] },
  words: { flex: 1, gap: space[1] },
});
