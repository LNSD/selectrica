import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight, Cloud, Server, Settings } from './icons';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

const symbols = {
  cloud: Cloud,
  server: Server,
  settings: Settings,
} as const satisfies {
  readonly [symbol: string]: LucideIcon;
};

/**
 * One answer to a screen's question, or the way to Settings when Home has no workspace to show: the whole card is a
 * button that opens what it names (adr-016 decision 6).
 */
export const ChoiceCard = ({
  symbol,
  title,
  line,
  onPress,
  disabled = false,
}: {
  readonly symbol: keyof typeof symbols;
  readonly title: string;
  /** Absent while it is not known yet; its place stays, so the card does not move when it comes. */
  readonly line: string | undefined;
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
          <Text variant="subhead" color="textSecondary">
            {line ?? ' '}
          </Text>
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
});
