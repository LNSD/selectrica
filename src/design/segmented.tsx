import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { radius, space } from './space';
import { type Font, Text, TextProvider } from './text';
import { useTheme } from './theme';

/**
 * A choice between two or three views of one page, side by side in one outline (adr-016 decision 6): the one shown
 * takes the primary fill. A tap on it changes nothing.
 */
export const Segmented = <Value extends string>({
  options,
  value,
  onChange,
}: {
  readonly options:
    | readonly [Option<Value>, Option<Value>]
    | readonly [Option<Value>, Option<Value>, Option<Value>];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
}) => {
  const { colors } = useTheme();
  return (
    <View role="radiogroup" style={[styles.box, { borderColor: colors.controlOutline }]}>
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Control
            key={option.value}
            role="radio"
            name={option.name ?? option.label}
            checked={chosen}
            onPress={() => {
              if (!chosen) onChange(option.value);
            }}
            pressedFill={chosen ? 'primaryPressed' : undefined}
            pressedOutline={chosen ? 'primaryLabel' : undefined}
            radius={innerRadius}
            style={[styles.option, chosen ? { backgroundColor: colors.primaryFill } : undefined]}
          >
            <TextProvider font={option.font}>
              <Text
                variant="subhead"
                color={chosen ? 'primaryLabel' : 'textPrimary'}
                style={styles.label}
              >
                {option.label}
              </Text>
            </TextProvider>
          </Control>
        );
      })}
    </View>
  );
};

interface Option<Value> {
  readonly value: Value;
  readonly label: string;
  /** The option's name, when its label alone does not say what it is of. */
  readonly name?: string;
  /** The font the label is drawn in, for a choice of one. Without it, the app's. */
  readonly font?: Font;
}

/** Follows the outline's corner at the width of the gap between them. */
const innerRadius = radius.control - space[1];

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    gap: space[1],
    padding: space[1],
    borderWidth: 1,
    borderRadius: radius.control,
  },
  option: { flex: 1, paddingHorizontal: space[2] },
  label: { textAlign: 'center' },
});
