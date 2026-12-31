import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Control } from './control';
import { Icon } from './icon';
import { radius, space } from './space';
import { Text } from './text';

/**
 * One thing to do to what a sheet is about: its symbol and its words. Busy, an indicator takes the symbol's place and
 * `busyText` that of the words.
 */
export const SheetRow = ({
  icon,
  label,
  isDanger = false,
  busyText,
  disabled = false,
  onPress,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  /** For what cannot be undone. */
  readonly isDanger?: boolean;
  /** What it does now; undefined while it does not run. */
  readonly busyText?: string | undefined;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) => {
  const ink = disabled ? 'textDisabled' : isDanger ? 'exit' : 'textPrimary';
  const words = busyText ?? label;
  return (
    <Control
      role="button"
      name={words}
      onPress={onPress}
      disabled={disabled}
      busy={busyText !== undefined}
      radius={radius.control}
      style={styles.row}
    >
      <View style={styles.line}>
        {busyText === undefined ? (
          <Icon icon={icon} size={24} color={ink} />
        ) : (
          <BusyIndicator size={24} color={ink} />
        )}
        <Text variant="body" color={ink} style={styles.words}>
          {words}
        </Text>
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  row: { paddingVertical: space[2], paddingHorizontal: space[2] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  words: { flex: 1 },
});
