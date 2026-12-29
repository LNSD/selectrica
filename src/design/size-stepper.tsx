import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * A choice of one size of a few, in order: what it is of and the size in words, then a smaller and a larger button with
 * a mark for each step between them. A tap moves one step, and the button that has no step left is disabled.
 */
export const SizeStepper = <Step extends number>({
  label,
  words,
  smallerName,
  largerName,
  steps,
  value,
  onChange,
}: {
  readonly label: string;
  /** The size chosen, in words. */
  readonly words: string;
  readonly smallerName: string;
  readonly largerName: string;
  /** Every size, the smallest first. */
  readonly steps: ReadonlyArray<Step>;
  readonly value: Step;
  readonly onChange: (value: Step) => void;
}) => {
  const { colors } = useTheme();
  const at = steps.indexOf(value);
  const button = (name: string, letter: 'footnoteStrong' | 'heading', to: Step | undefined) => (
    <Control
      role="button"
      name={name}
      disabled={to === undefined}
      onPress={() => {
        if (to !== undefined) onChange(to);
      }}
      radius={radius.control}
      style={[
        styles.button,
        {
          borderColor: colors.controlOutline,
          borderStyle: to === undefined ? 'dashed' : 'solid',
        },
      ]}
    >
      <Text
        variant={letter}
        role="none"
        color={to === undefined ? 'textDisabled' : 'textPrimary'}
        allowFontScaling={false}
      >
        A
      </Text>
    </Control>
  );
  return (
    <View style={styles.stepper}>
      <View style={styles.head}>
        <Text variant="headline">{label}</Text>
        <Text variant="subhead" color="textSecondary">
          {words}
        </Text>
      </View>
      <View style={styles.line}>
        {button(smallerName, 'footnoteStrong', steps[at - 1])}
        <View style={styles.track}>
          <View style={[styles.rail, { backgroundColor: colors.controlOutline }]} />
          {steps.map((step) => (
            <View key={step} style={styles.place}>
              <View
                style={
                  step === value
                    ? [styles.chosen, { backgroundColor: colors.primaryFill }]
                    : [
                        styles.step,
                        { backgroundColor: colors.raised, borderColor: colors.controlOutline },
                      ]
                }
              />
            </View>
          ))}
        </View>
        {button(largerName, 'heading', steps[at + 1])}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  stepper: { gap: space[2] },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space[3],
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  button: { width: minimumTarget, alignItems: 'center', borderWidth: 1 },
  track: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  rail: { position: 'absolute', left: 0, right: 0, top: space[2] - 1, height: 2 },
  place: { width: space[4], height: space[4], alignItems: 'center', justifyContent: 'center' },
  step: { width: space[2], height: space[2], borderWidth: 2, borderRadius: space[1] },
  chosen: { width: space[4], height: space[4], borderRadius: space[2] },
});
