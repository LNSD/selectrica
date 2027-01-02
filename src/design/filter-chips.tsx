import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { minimumTarget, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * What a list is narrowed to, as light chips of which exactly one is chosen: that one has a pale fill and a bold label, so
 * the list stays the heaviest thing on the page. They stay on one row, where a label with no room wraps inside its chip. A
 * tap on the chosen one changes nothing.
 */
export const FilterChips = <Value extends string>({
  options,
  value,
  onChange,
}: {
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly value: Value;
  readonly onChange: (value: Value) => void;
}) => {
  const { colors } = useTheme();
  return (
    <View role="radiogroup" style={styles.chips}>
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Control
            key={option.value}
            role="radio"
            name={option.label}
            checked={chosen}
            onPress={() => {
              if (!chosen) onChange(option.value);
            }}
            radius={minimumTarget / 2}
            style={[
              styles.chip,
              chosen
                ? { backgroundColor: colors.selected, borderColor: colors.selected }
                : { borderColor: colors.controlOutline },
            ]}
          >
            <Text variant={chosen ? 'subheadStrong' : 'subhead'} style={styles.label}>
              {option.label}
            </Text>
          </Control>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space[2] },
  chip: { flexShrink: 1, borderWidth: 1, paddingHorizontal: space[4] },
  label: { textAlign: 'center' },
});
