import { StyleSheet, View } from 'react-native';
import { TaskText, useBusyPhase } from './busy';
import { barParts, type DayCount, partColor, partGap, plotHeight } from './day-bar-parts';
import { space } from './space';
import { useTheme } from './theme';

export type { DayCount } from './day-bar-parts';

// The day bars (adr-016 decision 21): how busy each of the last days was, and on which of them something failed.

const barWidth = space[2];
const barGap = space[1];

/**
 * One bar per day, the first of `days` on the left. The bars narrow when there are more than fit. What they count
 * and over which days is said above them. With no days it draws nothing.
 */
export const DayBars = ({
  days,
  spoken,
}: {
  /** Oldest first. */
  readonly days: ReadonlyArray<DayCount>;
  /** The whole chart in one sentence. */
  readonly spoken: string;
}) => {
  const { colors } = useTheme();
  if (days.length === 0) return null;
  const highest = Math.max(...days.map(({ total }) => total));
  return (
    <View accessible role="img" accessibilityLabel={spoken} style={styles.plot}>
      {days.map((day, place) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a day is told only by its place, and a bar holds no state.
        <View key={place} style={styles.bar}>
          {barParts(day, highest).map(({ kind, height }) => (
            <View
              key={kind}
              style={[styles.part, { height, backgroundColor: colors[partColor[kind]] }]}
            />
          ))}
        </View>
      ))}
    </View>
  );
};

/**
 * The bars' place while their numbers load, as tall as they are. From the short delay the task text stands beside the
 * indicator (adr-016 decision 13).
 */
export const DayBarsLoading = ({ taskText }: { readonly taskText: string }) => {
  const late = useBusyPhase(true) === 'late';
  return (
    <View accessible role="img" accessibilityLabel={taskText} style={styles.waiting}>
      <TaskText late={late} size={24} variant="footnote" text={taskText} />
    </View>
  );
};

const styles = StyleSheet.create({
  plot: { flexDirection: 'row', height: plotHeight, gap: barGap, maxWidth: '100%' },
  bar: { width: barWidth, flexShrink: 1, justifyContent: 'flex-end', gap: partGap },
  part: { borderRadius: 2 },
  waiting: { height: plotHeight, flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
