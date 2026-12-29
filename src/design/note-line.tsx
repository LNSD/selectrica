import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { Clock } from './icons';
import { LineBox } from './line-box';
import type { Member } from './palette';
import { radius, space } from './space';
import { agentStatus, messageKind } from './status';
import { Text } from './text';
import { useTheme } from './theme';

/** What a note tells of: work under way, something that needs a person, or work as it was last known. */
export type NoteKind = 'working' | 'warning' | 'saved';

export const noteForm: {
  readonly [K in NoteKind]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  working: agentStatus.working,
  warning: messageKind.warning,
  saved: { icon: Clock, color: 'offline' },
};

/**
 * One thing more about a row, on a quiet surface: a symbol, words cut where two lines do not hold them, and a time kept
 * whole. The symbol and the time stand on the first line.
 */
export const NoteLine = ({
  kind,
  text,
  aside,
}: {
  readonly kind: NoteKind;
  readonly text: string;
  readonly aside?: string | undefined;
}) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: colors.pressed }]}>
      <LineBox variant="footnote">
        <Icon icon={noteForm[kind].icon} size={16} color={noteForm[kind].color} />
      </LineBox>
      <Text variant="footnote" numberOfLines={2} style={styles.text}>
        {text}
      </Text>
      {aside === undefined ? null : (
        <Text variant="footnote" color="textSecondary">
          {aside}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    marginTop: space[2],
    paddingVertical: space[2],
    paddingHorizontal: space[2],
    borderRadius: radius.tile,
  },
  text: { flex: 1 },
});
