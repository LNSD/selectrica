import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { TaskText } from '../../design/busy';
import { MarkedRow } from '../../design/card-rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { Detail, KeptRun, Runs } from '../../services/autopilot-page';
import type { PlaceId } from '../../services/workspace-list';
import { openPrompt } from '../session';
import { type Runner, runText, skippedText } from './page-messages';
import { openInBrowser, useIssue } from './page-view';
import { markOfRun, outcomeOfRun, type RunItem } from './runs';

/** Where the runs of an autopilot are, for what their rows open. */
export interface RunsOf {
  readonly place: PlaceId;
  /** The workspace's part of a web address. */
  readonly slug: string;
  readonly runner: Runner;
  readonly now: number;
}

/** One run. It opens the issue it made in the browser, or the page of the agent that ran without one. */
const RunRow = ({ run, place, slug, runner, now }: RunsOf & { readonly run: KeptRun }) => {
  const navigation = useNavigation();
  const { name, address } = useIssue(place, slug, run.issue);
  const outcome = outcomeOfRun(run);
  const tap =
    outcome === 'made-issue' && address !== undefined
      ? { opens: 'browser' as const, onPress: () => openInBrowser(address) }
      : outcome === 'finished' && runner.kind === 'agent'
        ? {
            opens: 'screen' as const,
            onPress: () => navigation.navigate('Agent', { agent: runner.id }),
          }
        : undefined;
  return (
    <MarkedRow
      mark={markOfRun(outcome)}
      {...runText(run, name, now)}
      quiet={outcome === 'skipped'}
      tap={tap}
    />
  );
};

/**
 * The rows of a card of runs. Those skipped one after another are one row, which opens to them in place. A hook and not a
 * component, as `RowCard` draws its lines between its direct children.
 */
export const useRunRows = (items: ReadonlyArray<RunItem>, of: RunsOf): ReadonlyArray<ReactNode> => {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  return items.flatMap((item) => {
    if (item.kind === 'run') return [<RunRow key={item.run.id} run={item.run} {...of} />];
    // Named by its latest run, so it stays open when older ones load.
    const id = item.runs[0]?.id ?? '';
    const isOpen = open.has(id);
    const toggle = () =>
      setOpen(
        (before) => new Set(isOpen ? [...before].filter((each) => each !== id) : [...before, id]),
      );
    return [
      <MarkedRow
        key={`skipped ${id}`}
        mark="skipped"
        {...skippedText(item, of.now)}
        quiet
        tap={{ opens: isOpen ? 'less' : 'more', onPress: toggle }}
      />,
      ...(isOpen ? item.runs.map((run) => <RunRow key={run.id} run={run} {...of} />) : []),
    ];
  });
};

const nothing = () => {};

/** What `PartNotLoaded` needs of a part, whether or not it was read yet. */
export const usePart = (part: Detail | Runs | undefined) => {
  const prompt = useAtomSet(openPrompt);
  return {
    failure: part?.failure ?? Option.none(),
    loading: part?.loading ?? true,
    heldUntil: part?.heldUntil ?? Option.none(),
    onTryAgain: part?.tryAgain ?? nothing,
    onSignInAgain: () => prompt(),
  };
};

/** A part that loads, in one line. */
export const Loading = ({ text }: { readonly text: string }) => (
  <View style={styles.loading}>
    <TaskText late size={16} variant="footnote" text={text} />
  </View>
);

/** A part of the page under its short title. */
export const Part = ({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) => (
  <View style={styles.part}>
    <Text variant="subhead" color="textSecondary" role="heading">
      {title}
    </Text>
    {children}
  </View>
);

const styles = StyleSheet.create({
  part: { gap: space[2] },
  loading: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
