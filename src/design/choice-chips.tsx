import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { Check } from './icons';
import { minimumTarget, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** Chips of which at most one is chosen, going on to a new line where the next has no room. `label` says what they choose. */
export const ChoiceChips = ({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <View style={styles.choice}>
    <Text variant="subhead" color="textSecondary">
      {label}
    </Text>
    <View role="radiogroup" accessibilityLabel={label} style={styles.chips}>
      {children}
    </View>
  </View>
);

/** One of them. The chosen one is told by its fill and a check. A tap on it changes nothing. */
export const ChoiceChip = ({
  label,
  chosen,
  onChoose,
  disabled = false,
}: {
  readonly label: string;
  readonly chosen: boolean;
  readonly onChoose: () => void;
  readonly disabled?: boolean;
}) => {
  const { colors } = useTheme();
  const ink = disabled ? 'textDisabled' : 'textPrimary';
  return (
    <Control
      role="radio"
      name={label}
      checked={chosen}
      disabled={disabled}
      onPress={() => {
        if (!chosen) onChoose();
      }}
      pressedFill={chosen ? 'primaryPressed' : 'pressed'}
      pressedOutline={chosen ? 'primaryLabel' : 'textPrimary'}
      radius={minimumTarget / 2}
      style={[
        styles.chip,
        chosen
          ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
          : { borderColor: colors.controlOutline, borderStyle: disabled ? 'dashed' : 'solid' },
      ]}
    >
      <View style={styles.words}>
        {chosen ? <Icon icon={Check} size={16} color="primaryLabel" /> : null}
        <Text variant="subhead" color={chosen ? 'primaryLabel' : ink} style={styles.label}>
          {label}
        </Text>
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  choice: { gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { maxWidth: '100%', borderWidth: 1, paddingHorizontal: space[4] },
  words: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[1] },
  label: { flexShrink: 1 },
});
