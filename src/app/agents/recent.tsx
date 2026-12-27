import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Data, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { View } from 'react-native';
import type { AgentId } from '../../client/agents';
import { History, HistoryLoading } from '../../design/history';
import { Text } from '../../design/text';
import { appRuntime } from '../../runtime/runtime';
import { openRuns, type RunsOf } from '../../services/runs';
import type { KeptTask, TaskCopy } from '../../services/tasks';
import { type Place, placeKey } from '../../services/workspace-list';
import { PartNotLoaded, PartNotUpdated } from '../request-state/part-not-loaded';
import { isRefused } from '../request-state/refusal';
import { openPrompt } from '../session';
import { olderRecentText, recentText, runEntry } from './run-messages';
import { Section } from './section';

/** Whose runs are read, equal by value so a re-render reads the same ones. */
class RunsKey extends Data.Class<RunsOf> {}

/** The recent work of one agent in one place. Leaving it unread stops its requests, so no late reply has a page to reach. */
const runsOf = Atom.family((of: RunsKey) => appRuntime.atom(Stream.unwrap(openRuns(of))));

/** What is read of the recent runs of `agent` in `place`; undefined until the read starts. */
const useRunsOf = (place: Place, agent: AgentId) => {
  const result = useAtomValue(
    runsOf(new RunsKey({ place: placeKey(place), workspace: place.workspace, agent })),
  );
  return AsyncResult.isSuccess(result) ? result.value : undefined;
};

/** Whether the server has answered that no run of the agent ever ended; false while that is not known. */
export const useNoRunEnded = (place: Place, agent: AgentId) => {
  const recent = useRunsOf(place, agent);
  return (
    recent !== undefined &&
    !recent.hasMore &&
    Option.exists(recent.runs, (runs) => runs.length === 0)
  );
};

const nothing = () => {};

/**
 * The latest runs of an agent that ended. They are read when the page opens and kept nowhere, so offline there are none
 * to show unless this page loaded them before. They load, fail and are tried again by themselves, whatever the rest of
 * the page does, and are left out for a person the server refuses them to.
 */
export const RecentWork = ({
  place,
  agent,
  tasks,
  now,
}: {
  readonly place: Place;
  readonly agent: AgentId;
  /** Names the issue of a run when it holds it. */
  readonly tasks: TaskCopy | undefined;
  readonly now: number;
}) => {
  const recent = useRunsOf(place, agent);
  const prompt = useAtomSet(openPrompt);
  const failure = recent?.failure ?? Option.none();
  if (isRefused(failure)) return null;

  const part = {
    failure,
    loading: recent?.loading ?? true,
    heldUntil: recent?.heldUntil ?? Option.none(),
    onTryAgain: recent?.tryAgain ?? nothing,
    onSignInAgain: () => prompt(),
  };
  if (recent === undefined || Option.isNone(recent.runs))
    return (
      <Section title={recentText.title}>
        <PartNotLoaded
          {...part}
          texts={recentText}
          placeholder={
            <View accessible accessibilityLabel={recentText.loading}>
              <HistoryLoading rows={3} />
            </View>
          }
        />
      </Section>
    );

  const issues = new Map<string, KeptTask['issue']>(
    (tasks?.tasks ?? []).flatMap(({ issue }) => (issue === undefined ? [] : [[issue.id, issue]])),
  );
  const runs = recent.runs.value;
  const { hasMore, wantsMore, loading, showMore } = recent;
  // A load for more that failed is tried again below, and is not offered twice.
  const offersMore = hasMore && !(wantsMore && Option.isSome(failure));
  const loadsMore = wantsMore && loading;
  return (
    <Section title={recentText.title}>
      {runs.length === 0 ? <Text color="textSecondary">{recentText.none}</Text> : null}
      <History
        entries={runs.map((run) =>
          runEntry(run, run.issue === undefined ? undefined : issues.get(run.issue), now),
        )}
        {...(offersMore
          ? {
              action: {
                label: loadsMore ? recentText.loadingMore : recentText.showMore,
                onPress: loadsMore ? nothing : showMore,
              },
            }
          : {})}
      />
      <PartNotUpdated {...part} texts={olderRecentText} />
    </Section>
  );
};
