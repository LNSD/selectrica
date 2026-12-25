import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { type ComputerState, computerState } from './computer-card';
import { Control } from './control';
import { Icon } from './icon';
import { Bot, ChevronRight, Cloud, Monitor, Server, Settings } from './icons';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

const symbols = {
  agents: Bot,
  cloud: Cloud,
  runtimes: Monitor,
  server: Server,
  settings: Settings,
} as const satisfies {
  readonly [symbol: string]: LucideIcon;
};

/**
 * One answer to a screen's question, or one view Home opens: the whole card is a button that opens what it names (adr-016
 * decision 6).
 */
export const ChoiceCard = ({
  symbol,
  title,
  line,
  mark,
  onPress,
  disabled = false,
}: {
  readonly symbol: keyof typeof symbols;
  readonly title: string;
  /** Absent while it is not known yet; its place stays, so the card does not move when it comes. */
  readonly line: string | undefined;
  /** The state the line tells, drawn before it. The line says it in words too. */
  readonly mark?: ComputerState | undefined;
  readonly onPress: () => void;
  readonly disabled?: boolean;
}) => {
  const { colors } = useTheme();
  const ink = disabled ? 'textDisabled' : 'textPrimary';
  return (
    <Control
      role="button"
      name={line === undefined ? title : `${title}, ${line}`}
      onPress={onPress}
      disabled={disabled}
      radius={radius.control}
      style={[
        styles.card,
        {
          backgroundColor: disabled ? undefined : colors.background,
          borderColor: colors.controlOutline,
          borderStyle: disabled ? 'dashed' : 'solid',
        },
      ]}
    >
      <View style={styles.row}>
        <View style={[styles.symbol, { backgroundColor: colors.pressed }]}>
          <Icon icon={symbols[symbol]} size={24} color={ink} />
        </View>
        <View style={styles.text}>
          <Text variant="headline" color={ink}>
            {title}
          </Text>
          <View style={styles.line}>
            {mark === undefined ? null : (
              <Icon icon={computerState[mark].icon} size={16} color={computerState[mark].color} />
            )}
            <Text variant="subhead" color="textSecondary" style={styles.words}>
              {line ?? ' '}
            </Text>
          </View>
        </View>
        <Icon icon={ChevronRight} size={20} color="textSecondary" />
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  card: { padding: space[4], borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  symbol: {
    width: minimumTarget,
    height: minimumTarget,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  words: { flexShrink: 1 },
});
