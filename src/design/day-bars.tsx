import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { BusyIndicator, useBusyPhase } from './busy';
import { barParts, type DayCount, partColor, partGap, plotHeight } from './day-bar-parts';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

export type { DayCount } from './day-bar-parts';

// The day bars (adr-016 decision 21): how busy each of the last days was, and on which of them something failed.

const barWidth = space[2];
const barGap = space[1];

/** The chart's place, the same with its numbers and without: the plot, then one line of small text under it. */
const Frame = ({
  spoken,
  line,
  children,
}: {
  readonly spoken: string;
  readonly line: string;
  readonly children: ReactNode;
}) => (
  <View accessible role="img" accessibilityLabel={spoken} style={styles.frame}>
    {children}
    <Text variant="caption" color="textSecondary" numberOfLines={1}>
      {line}
    </Text>
  </View>
);

/**
 * One bar per day, the first of `days` on the left, over the caption. The bars narrow when there are more than fit.
 * The chart sits at the right edge of its container. With no days it draws nothing.
 */
export const DayBars = ({
  days,
  caption,
  spoken,
}: {
  /** Oldest first. */
  readonly days: ReadonlyArray<DayCount>;
  readonly caption: string;
  /** The whole chart in one sentence. */
  readonly spoken: string;
}) => {
  const { colors } = useTheme();
  if (days.length === 0) return null;
  const highest = Math.max(...days.map(({ total }) => total));
  return (
    <Frame spoken={spoken} line={caption}>
      <View style={styles.plot}>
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
    </Frame>
  );
};

/**
 * The bars' place while their numbers load, as large as `count` bars with their caption. From the short delay the
 * task text stands in the caption's line (adr-016 decision 13).
 */
export const DayBarsLoading = ({
  count,
  caption,
  taskText,
}: {
  readonly count: number;
  readonly caption: string;
  readonly taskText: string;
}) => {
  const late = useBusyPhase(true) === 'late';
  return (
    <Frame spoken={taskText} line={late ? taskText : caption}>
      <View style={[styles.waiting, { width: count * (barWidth + barGap) - barGap }]}>
        <BusyIndicator size={24} color="textSecondary" />
      </View>
    </Frame>
  );
};

const styles = StyleSheet.create({
  frame: { alignItems: 'flex-end', gap: space[1] },
  plot: { flexDirection: 'row', height: plotHeight, gap: barGap, maxWidth: '100%' },
  bar: { width: barWidth, flexShrink: 1, justifyContent: 'flex-end', gap: partGap },
  part: { borderRadius: 2 },
  waiting: {
    height: plotHeight,
    maxWidth: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
