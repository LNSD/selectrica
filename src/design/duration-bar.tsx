import { StyleSheet, View } from 'react-native';
import { type Outcome, outcomeForm } from './outcome';
import { space } from './space';
import { useTheme } from './theme';

/**
 * How much of its limit something took, coloured by how it ended (adr-016 decision 8b). The value stands in words beside
 * it, so a screen reader skips the bar.
 */
export const DurationBar = ({
  share,
  outcome,
}: {
  /** The part of the limit it took, from 0 to 1. More fills the bar. */
  readonly share: number;
  readonly outcome: Outcome;
}) => {
  const { colors } = useTheme();
  return (
    <View
      testID="duration-bar"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.track, { backgroundColor: colors.pressed, borderColor: colors.separator }]}
    >
      <View
        style={[
          styles.fill,
          {
            width: `${Math.min(1, Math.max(0, share)) * 100}%`,
            backgroundColor: colors[outcomeForm[outcome].color],
          },
        ]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  track: { height: space[2], borderRadius: space[1], borderWidth: 1, overflow: 'hidden' },
  // The shortest answer still shows as a sliver.
  fill: { height: '100%', minWidth: space[1], borderRadius: space[1] },
});
