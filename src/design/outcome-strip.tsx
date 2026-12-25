import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import { type Outcome, outcomeForm } from './outcome';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** A failure stands tall over the rest, so it is told by its height as well as its colour. */
const heights: { readonly [O in Outcome]: number } = {
  answered: space[2],
  failed: space[8],
  stopped: space[1],
};

/** From this many blocks on they stand closer, so each keeps a width to see. */
const many = 24;

/**
 * One block for each outcome, the oldest first (adr-016 decision 8b). A screen reader skips it: the words beside it say
 * the same.
 */
export const OutcomeStrip = ({
  outcomes,
  start,
  end,
}: {
  readonly outcomes: ReadonlyArray<Outcome>;
  /** The times of the first and the last block. */
  readonly start?: string;
  readonly end?: string;
}) => {
  const { colors } = useTheme();
  return (
    <View
      testID="outcome-strip"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View style={[styles.blocks, { gap: outcomes.length < many ? space[1] : 1 }]}>
        {outcomes.map((outcome, index) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: a block is only its place in the strip and holds no state.
            key={index}
            testID={`block ${outcome}`}
            style={[
              styles.block,
              { height: heights[outcome], backgroundColor: colors[outcomeForm[outcome].color] },
            ]}
          />
        ))}
      </View>
      {start === undefined || end === undefined ? null : (
        <View style={styles.times}>
          <Text variant="footnote" color="textSecondary">
            {start}
          </Text>
          <Text variant="footnote" color="textSecondary">
            {end}
          </Text>
        </View>
      )}
    </View>
  );
};

/** A card that opens what its strip sums up: the title, the strip and the count in words. */
export const StripCard = ({
  title,
  line,
  outcomes,
  onPress,
}: {
  readonly title: string;
  readonly line: string;
  readonly outcomes: ReadonlyArray<Outcome>;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name={`${title}, ${line}`}
      onPress={onPress}
      radius={radius.control}
      style={[styles.card, { backgroundColor: colors.raised, borderColor: colors.controlOutline }]}
    >
      <View style={styles.row}>
        <View style={styles.words}>
          <Text variant="headline">{title}</Text>
          {outcomes.length === 0 ? null : <OutcomeStrip outcomes={outcomes} />}
          <Text variant="subhead" color="textSecondary">
            {line}
          </Text>
        </View>
        <Icon icon={ChevronRight} size={20} color="textSecondary" />
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  blocks: { flexDirection: 'row', alignItems: 'flex-end', minHeight: space[8] },
  block: { flex: 1, maxWidth: space[12], borderRadius: 2 },
  times: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: space[3],
    marginTop: space[1],
  },
  card: { padding: space[3], borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  words: { flex: 1, gap: space[1] },
});
