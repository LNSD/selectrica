import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { minimumTarget, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * Chips of which at most one is chosen, going on to a new line where the next has no room. `label` says what they choose.
 * `ofPills` is for `ChoicePill`, whose targets already keep the lines apart.
 */
export const ChoiceChips = ({
  label,
  ofPills = false,
  children,
}: {
  readonly label: string;
  readonly ofPills?: boolean;
  readonly children: ReactNode;
}) => (
  <View style={ofPills ? undefined : styles.choice}>
    <Text variant="subhead" color="textSecondary">
      {label}
    </Text>
    <View
      role="radiogroup"
      accessibilityLabel={label}
      style={[styles.chips, ofPills && styles.ofPills]}
    >
      {children}
    </View>
  </View>
);

/** One of them. The chosen one is told by its fill alone, so choosing moves nothing. A tap on it changes nothing. */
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
      <Text variant="subhead" color={chosen ? 'primaryLabel' : ink} style={styles.label}>
        {label}
      </Text>
    </Control>
  );
};

const styles = StyleSheet.create({
  choice: { gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  ofPills: { rowGap: 0 },
  chip: { maxWidth: '100%', borderWidth: 1, paddingHorizontal: space[4] },
  label: { textAlign: 'center' },
});
