import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { type Answer, AnswerPanel } from '../../design/answer-panel';
import { ActionRow, LabelledRow, RowCard } from '../../design/card-rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { Detail, KeptRun, Runs } from '../../services/autopilot-page';
import { useToldProblem } from '../connection/view';
import { usePullControl } from '../pull-control';
import { unreadableItemText } from '../request-state/messages';
import { PartNotLoaded, PartNotUpdated } from '../request-state/part-not-loaded';
import { SavedDate } from '../request-state/saved-data';
import { ScreenScroll } from '../screen-scroll';
import { savedText } from '../workspace/messages';
import { answersOf, type Way } from './answers';
import { OnAutopilot, type OnAutopilotShown } from './on-autopilot';
import {
  createdText,
  modeText,
  olderRunsText,
  olderTriggersText,
  promptText,
  propertyText,
  type Runner,
  runsText,
  summaryText,
  triggersText,
  triggerText,
} from './page-messages';
import { openInBrowser, useDetail, useIssue, useProjectTitle, useRuns } from './page-view';
import { Loading, Part, type RunsOf, usePart, useRunRows } from './run-rows';
import { inRows, lastOf, recentRows, withoutRun } from './runs';
import { hasUntoldRun } from './standing';
import { pullAutopilots, reloadAutopilots, useNames } from './view';

/**
 * One autopilot, to read only (prd-007, "Check the autopilots"): why it last failed, what it made and when it runs next,
 * then its prompt, runs, triggers and properties. The top comes from the list, so it shows with no wait. The rest loads
 * in parts of its own.
 */
export default function AutopilotDetail({
  route,
}: StaticScreenProps<{ readonly autopilot: string }>) {
  return <OnAutopilot id={route.params.autopilot}>{(shown) => <Page {...shown} />}</OnAutopilot>;
}

const Page = ({ autopilot, list, reading, workspace, runner, notice }: OnAutopilotShown) => {
  const { now, loadedAt, stale } = reading;
  const detail = useDetail(list, autopilot.id);
  const runs = useRuns(list, autopilot.id);
  const read = Option.getOrUndefined(runs?.read ?? Option.none());
  const copy = Option.getOrUndefined(detail?.triggers ?? Option.none());
  const project = useProjectTitle(list, autopilot.project);
  const last = lastOf(autopilot, loadedAt, read);
  const issue = useIssue(list, workspace.slug, last.run?.issue);
  const isOffline = useIsOffline();
  const goTo = useWay();
  const navigation = useNavigation();

  const reload = useAtomSet(reloadAutopilots);
  useEffect(() => reload(), [reload]);
  // The server says nothing when it drops a run it reached too late, so the list is asked for once its time is past.
  const isUntold = hasUntoldRun([autopilot], reading);
  useEffect(() => {
    if (isUntold) reload();
  }, [isUntold, reload]);

  const pull = useAtomSet(pullAutopilots);
  const { waiting } = useAtomValue(pullAutopilots);
  const refreshControl = usePullControl({
    refreshing: waiting,
    onRefresh: () => {
      pull();
      detail?.tryAgain();
      runs?.tryAgain();
    },
  });

  const answers = answersOf({
    autopilot,
    reading,
    checking: list.refreshing && !isOffline,
    triggers: copy?.triggers,
    last,
    missing: isOffline
      ? 'notOnPhone'
      : Option.isSome(runs?.failure ?? Option.none())
        ? 'failed'
        : 'loading',
    issue: issue.name,
    address: issue.address,
    runner,
    project,
  }).map(
    ({ way, isLastRun = false, ...answer }): Answer => ({
      ...answer,
      ...(way === undefined
        ? {}
        : {
            way: {
              label: way.label,
              opens: way.to === 'issue' ? 'browser' : 'screen',
              onPress: () => goTo(way),
            },
          }),
      ...(isLastRun && last.outcome !== 'never'
        ? {
            all: {
              label: runsText.all(read?.total),
              onPress: () => navigation.navigate('AutopilotRuns', { autopilot: autopilot.id }),
            },
          }
        : {}),
    }),
  );
  const of: RunsOf = { place: list, slug: workspace.slug, runner, now };
  return (
    <ScreenScroll refreshControl={refreshControl}>
      {notice}
      <View style={styles.top}>
        <Text variant="heading">{autopilot.title}</Text>
        <Text variant="subhead" color="textSecondary">
          {summaryText(autopilot, copy?.triggers, runner, now)}
        </Text>
        <SavedDate stale={stale} loadTime={savedText(loadedAt, now)} refreshing={list.refreshing} />
      </View>
      <AnswerPanel answers={answers} />
      <Prompt detail={detail} />
      <RecentRuns runs={runs} last={last.run} of={of} />
      <Triggers detail={detail} now={now} />
      <Properties autopilot={autopilot} workspace={workspace} runner={runner} project={project} />
    </ScreenScroll>
  );
};

/** Whether the connection notice tells that nothing can be loaded now, for a reason other than the server's own trouble. */
const useIsOffline = () => {
  const problem = useToldProblem();
  return problem !== undefined && problem !== 'server-problem';
};

/** Follows the way on that the panel offers. */
const useWay = () => {
  const navigation = useNavigation();
  return (way: Way) => {
    switch (way.to) {
      case 'agent':
        return navigation.navigate('Agent', { agent: way.id });
      case 'runtimes':
        return navigation.navigate('Places', { screen: 'Runtimes' }, { pop: true });
      case 'issue':
        return openInBrowser(way.address);
    }
  };
};

/** How many lines of the prompt show at first, and the most of it that is laid out for them. */
const firstLines = 4;
const firstCharacters = 1_000;
/** A text up to this long never fills those lines. */
const alwaysFits = 120;

/** The first lines of the prompt, and all of it in place once asked for. */
const Prompt = ({ detail }: { readonly detail: Detail | undefined }) => {
  const part = usePart(detail);
  const [all, setAll] = useState(false);
  const prompt = detail?.prompt ?? Option.none();
  if (Option.isNone(prompt))
    return (
      <Part title={promptText.title}>
        <PartNotLoaded
          {...part}
          texts={promptText}
          placeholder={<Loading text={promptText.loading} />}
        />
      </Part>
    );
  const text = prompt.value.trim();
  if (text === '')
    return (
      <Part title={promptText.title}>
        <Text color="textSecondary">{promptText.none}</Text>
      </Part>
    );
  const isLong = text.length > alwaysFits || text.split('\n', firstLines + 1).length > firstLines;
  return (
    <Part title={promptText.title}>
      <RowCard>
        <View style={styles.prompt}>
          {isLong && !all ? (
            <Text numberOfLines={firstLines}>{text.slice(0, firstCharacters)}</Text>
          ) : (
            <Text>{text}</Text>
          )}
        </View>
        {isLong && !all ? (
          <ActionRow label={promptText.showAll} opens="more" onPress={() => setAll(true)} />
        ) : null}
      </RowCard>
    </Part>
  );
};

/** The runs before the last one, which the panel tells of with the way to all of them. Nothing when there are none. */
const RecentRuns = ({
  runs,
  last,
  of,
}: {
  readonly runs: Runs | undefined;
  /** The run the panel tells of, once it is known. */
  readonly last: KeptRun | undefined;
  readonly of: RunsOf;
}) => {
  const part = usePart(runs);
  const read = Option.getOrUndefined(runs?.read ?? Option.none());
  const rows = useRunRows(
    read === undefined ? [] : inRows(withoutRun(read, last)).slice(0, recentRows),
    of,
  );
  if (read === undefined)
    return (
      <Part title={runsText.recent()}>
        <PartNotLoaded
          {...part}
          texts={runsText}
          placeholder={<Loading text={runsText.loading} />}
        />
      </Part>
    );
  const notUpdated = <PartNotUpdated {...part} texts={olderRunsText} />;
  // A refresh that failed is still told, and tried again, where the runs would be.
  if (rows.length === 0) return notUpdated;
  return (
    <Part title={runsText.recent(last === undefined ? read.total : read.total - 1)}>
      <RowCard>{rows}</RowCard>
      {notUpdated}
    </Part>
  );
};

const Triggers = ({
  detail,
  now,
}: {
  readonly detail: Detail | undefined;
  readonly now: number;
}) => {
  const part = usePart(detail);
  const isOffline = useIsOffline();
  const copy = Option.getOrUndefined(detail?.triggers ?? Option.none());
  // The prompt comes in the same reply, so its failure is told once, with the one try again for both.
  const isToldAbove =
    !isOffline && Option.isSome(part.failure) && Option.isNone(detail?.prompt ?? Option.none());
  if (copy === undefined)
    return (
      <Part title={triggersText.title()}>
        {isToldAbove ? (
          <Text color="textSecondary">{triggersText.withPrompt}</Text>
        ) : (
          <PartNotLoaded
            {...part}
            texts={triggersText}
            placeholder={<Loading text={triggersText.loading} />}
          />
        )}
      </Part>
    );
  const { triggers, unreadable } = copy;
  return (
    <Part title={triggersText.title(triggers.length + unreadable)}>
      {triggers.length === 0 ? null : (
        <RowCard>
          {triggers.map((trigger) => (
            <LabelledRow key={trigger.id} {...triggerText(trigger, now)} />
          ))}
        </RowCard>
      )}
      {triggers.length === 0 && unreadable === 0 ? (
        <Text color="textSecondary">{triggersText.none}</Text>
      ) : null}
      {Array.from({ length: unreadable }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
        <Text key={index}>{unreadableItemText}</Text>
      ))}
      {isToldAbove ? (
        <Text color="textSecondary">{triggersText.asSaved(copy.loadedAt, now)}</Text>
      ) : (
        <PartNotUpdated {...part} texts={olderTriggersText(copy.loadedAt, now)} />
      )}
    </Part>
  );
};

const Properties = ({
  autopilot,
  workspace,
  runner,
  project,
}: Pick<OnAutopilotShown, 'autopilot' | 'workspace'> & {
  readonly runner: Runner;
  readonly project: string | undefined;
}) => {
  const navigation = useNavigation();
  const nameOf = useNames(workspace.id);
  const { creator, createdAt } = autopilot;
  return (
    <Part title={propertyText.title}>
      <RowCard>
        <LabelledRow
          label={propertyText.runsAs}
          value={runner.name ?? propertyText.notNamed}
          tap={
            runner.kind === 'agent'
              ? {
                  opens: 'screen',
                  onPress: () => navigation.navigate('Agent', { agent: runner.id }),
                }
              : undefined
          }
        />
        <LabelledRow label={propertyText.eachRun} value={modeText(autopilot.mode)} />
        <LabelledRow
          label={propertyText.project}
          value={
            autopilot.project === undefined
              ? propertyText.noProject
              : (project ?? propertyText.notNamed)
          }
        />
        <LabelledRow
          label={propertyText.createdBy}
          value={createdText(nameOf(creator), createdAt)}
        />
      </RowCard>
    </Part>
  );
};

const styles = StyleSheet.create({
  top: { gap: space[1] },
  prompt: { padding: space[3] },
});
