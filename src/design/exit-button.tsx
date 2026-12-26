import { StyleSheet, View } from 'react-native';
import { BusyIndicator, useBusyPhase } from './busy';
import { Control } from './control';
import { Icon } from './icon';
import { LogOut } from './icons';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * The way out, such as "Sign out", last on its screen: its icon, its words and their colour mark it together. Busy, an
 * indicator takes the icon's place, then after the short delay the task text takes the label's.
 */
export const ExitButton = ({
  label,
  onPress,
  busy = false,
  taskText,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly busy?: boolean;
  /** The words shown from the short delay until the task ends, such as "Signing out". */
  readonly taskText: string;
}) => {
  const { colors } = useTheme();
  const shown = useBusyPhase(busy) === 'late' ? taskText : label;
  return (
    <Control
      role="button"
      name={shown}
      onPress={onPress}
      busy={busy}
      radius={radius.control}
      style={[styles.box, { backgroundColor: colors.raised, borderColor: colors.separator }]}
    >
      <View style={styles.line}>
        {busy ? (
          <BusyIndicator size={24} color="exit" />
        ) : (
          <Icon icon={LogOut} size={24} color="exit" />
        )}
        <Text variant="headline" color="exit" style={styles.words}>
          {shown}
        </Text>
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  box: { borderWidth: 1, paddingVertical: space[3], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  words: { flex: 1 },
});
