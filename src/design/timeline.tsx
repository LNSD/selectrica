import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { DurationBar } from './duration-bar';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import { LineBox } from './line-box';
import { type Outcome, outcomeForm } from './outcome';
import { radius, space } from './space';
import { Text, useLineHeight } from './text';
import { useTheme } from './theme';

export interface TimelineRowProps {
  /** What a screen reader says: the whole row in one sentence. */
  readonly name: string;
  readonly time: string;
  readonly title: string;
  /** How it ended, or what happened, in words. */
  readonly words?: string;
  /** What was asked for and how long it took. Without it the row is something that happened, with a smaller mark. */
  readonly run?: {
    readonly outcome: Outcome;
    /** The part of its limit it took, from 0 to 1. */
    readonly share: number;
    /** The tries and the duration in words. */
    readonly took: string;
  };
  /** Whether a line leads on to the row under it. */
  readonly leadsOn: boolean;
  readonly onPress: () => void;
}

/** One row of a timeline (adr-016 decision 8b): one button that opens its detail, and one element to a screen reader. */
export const TimelineRow = ({
  name,
  time,
  title,
  words,
  run,
  leadsOn,
  onPress,
}: TimelineRowProps) => {
  const { colors } = useTheme();
  const lineHeight = useLineHeight();
  return (
    <Control
      role="button"
      name={name}
      onPress={onPress}
      radius={radius.control}
      testID="timeline-row"
    >
      <View style={styles.row}>
        <View style={styles.mark}>
          {/* Beside the title, under the time. */}
          <LineBox variant="headline" style={{ marginTop: lineHeight('footnote') }}>
            {run === undefined ? (
              <View style={[styles.small, { borderColor: colors.controlOutline }]} />
            ) : (
              <Icon
                icon={outcomeForm[run.outcome].icon}
                size={24}
                color={outcomeForm[run.outcome].color}
              />
            )}
          </LineBox>
          {leadsOn ? (
            <View style={[styles.line, { backgroundColor: colors.controlOutline }]} />
          ) : null}
        </View>
        <View style={styles.words}>
          <Text variant="footnote" color="textSecondary">
            {time}
          </Text>
          <Text variant="headline">{title}</Text>
          {words === undefined ? null : (
            <Text variant="subhead" color={run === undefined ? 'textSecondary' : 'textPrimary'}>
              {words}
            </Text>
          )}
          {run === undefined ? null : (
            <>
              <View style={styles.bar}>
                <DurationBar share={run.share} outcome={run.outcome} />
              </View>
              <Text variant="footnote" color="textSecondary">
                {run.took}
              </Text>
            </>
          )}
        </View>
        <View style={styles.open}>
          <Icon icon={ChevronRight} size={20} color="textSecondary" />
        </View>
      </View>
    </Control>
  );
};

/** A stretch of a timeline with nothing in it, told in one line beside a dotted one. */
export const TimelineGap = ({ words }: { readonly words: string }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <View
        style={[styles.mark, styles.dots]}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {dots.map((dot) => (
          <View key={dot} style={[styles.dot, { backgroundColor: colors.controlOutline }]} />
        ))}
      </View>
      <Text variant="footnote" color="textSecondary" style={styles.words}>
        {words}
      </Text>
    </View>
  );
};

const dots = ['first', 'second', 'third', 'fourth'] as const;

const side = 24;
const small = space[3];

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[3] },
  mark: { width: side, alignItems: 'center' },
  small: { width: small, height: small, borderRadius: small / 2, borderWidth: 2 },
  line: { flex: 1, width: 1, marginTop: space[1] },
  words: { flex: 1, paddingBottom: space[4] },
  bar: { marginVertical: space[1] },
  open: { justifyContent: 'center' },
  dots: { justifyContent: 'space-evenly', paddingBottom: space[4] },
  dot: { width: 2, height: 2, borderRadius: 1 },
});
