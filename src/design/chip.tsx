import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * One short value as a chip, to read and not to press: `filled` for what something is set up with, `outlined` for one of
 * many. A long value wraps inside its chip, never cut.
 */
export const Chip = ({
  label,
  kind,
  mark,
}: {
  readonly label: string;
  /** A small symbol before the label, such as a `RuntimeMark`. */
  readonly mark?: ReactNode;
  readonly kind: 'filled' | 'outlined';
}) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.chip,
        kind === 'filled'
          ? { backgroundColor: colors.pressed, borderColor: colors.pressed }
          : { borderColor: colors.controlOutline },
      ]}
    >
      {mark}
      <Text variant="subhead" style={styles.label}>
        {label}
      </Text>
    </View>
  );
};

/** Chips side by side, going on to a new line where the next has no room. */
export const Chips = ({ children }: { readonly children: ReactNode }) => (
  <View style={styles.chips}>{children}</View>
);

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  label: { flexShrink: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    maxWidth: '100%',
    paddingVertical: space[1],
    paddingHorizontal: space[3],
    borderWidth: 1,
    borderRadius: radius.control,
  },
});
