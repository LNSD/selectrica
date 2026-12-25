import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { BusyIndicator, useBusyPhase } from './busy';
import { Control } from './control';
import { Icon } from './icon';
import { Check, ChevronRight, LogOut } from './icons';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// The rows of adr-016 decision 6: a Headline title with an optional line below, `space-3` by `space-4` padding, no
// radius. Rows of one list touch.

const RowText = ({ title, below }: { readonly title: string; readonly below?: ReactNode }) => (
  <View style={styles.text}>
    <Text variant="headline">{title}</Text>
    {typeof below === 'string' ? (
      <Text variant="subhead" color="textSecondary">
        {below}
      </Text>
    ) : (
      below
    )}
  </View>
);

/** A row the person picks one of: selected, it takes the selected fill and a trailing `check` in the accent. */
export const SelectableRow = ({
  title,
  subtitle,
  leading,
  selected,
  onPress,
}: {
  readonly title: string;
  readonly subtitle?: string;
  /** A decorative mark before the title, such as an avatar. */
  readonly leading?: ReactNode;
  readonly selected: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="radio"
      name={subtitle === undefined ? title : `${title}, ${subtitle}`}
      onPress={onPress}
      radius={0}
      style={[styles.row, selected ? { backgroundColor: colors.selected } : undefined]}
    >
      <View style={styles.line}>
        {leading}
        <RowText title={title} below={subtitle} />
        {selected ? <Icon icon={Check} size={20} color="accent" /> : null}
      </View>
    </Control>
  );
};

/** A row that opens another screen, with a trailing `chevron-right`. `below` may be a status label. */
export const NavigationRow = ({
  icon,
  title,
  below,
  name,
  onPress,
}: {
  /** A leading outline icon that repeats the title. */
  readonly icon?: LucideIcon;
  readonly title: string;
  readonly below?: ReactNode;
  /** The control's name, when the row's lines are more than its title and a string. */
  readonly name?: string;
  readonly onPress: () => void;
}) => (
  <Control
    role="button"
    name={name ?? (typeof below === 'string' ? `${title}, ${below}` : title)}
    onPress={onPress}
    radius={0}
    style={styles.row}
  >
    <View style={styles.line}>
      {icon === undefined ? null : <Icon icon={icon} size={24} color="textPrimary" />}
      <RowText title={title} below={below} />
      <Icon icon={ChevronRight} size={20} color="textSecondary" />
    </View>
  </Control>
);

/**
 * The row that leaves, such as "Sign out": its icon, its words and their colour say so together. Busy, an indicator takes
 * the icon's place, then after the short delay the task text takes the label's.
 */
export const ExitRow = ({
  label,
  onPress,
  busy = false,
  taskText,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly busy?: boolean;
  readonly taskText: string;
}) => {
  const shown = useBusyPhase(busy) === 'late' ? taskText : label;
  return (
    <Control role="button" name={shown} onPress={onPress} busy={busy} radius={0} style={styles.row}>
      <View style={styles.line}>
        {busy ? (
          <BusyIndicator size={24} color="exit" />
        ) : (
          <Icon icon={LogOut} size={24} color="exit" />
        )}
        <Text variant="headline" color="exit" style={styles.text}>
          {shown}
        </Text>
      </View>
    </Control>
  );
};

/** A label above its value, read as one; a separator follows it. */
export const DetailRow = ({ label, value }: { readonly label: string; readonly value: string }) => {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${value}`}
      style={[styles.detail, { borderBottomColor: colors.separator }]}
    >
      <Text variant="subhead" color="textSecondary">
        {label}
      </Text>
      <Text variant="body" lineBreakStrategyIOS="standard" textBreakStrategy="simple">
        {value}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { paddingVertical: space[3], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  text: { flex: 1 },
  detail: { paddingVertical: space[3], gap: space[1], borderBottomWidth: StyleSheet.hairlineWidth },
});
