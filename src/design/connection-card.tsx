import { StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight, Server } from './icons';
import { useNarrow } from './narrow';
import { Person } from './person';
import { space } from './space';
import { type CardState, cardState, spokenState } from './status-card';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * Who is signed in, on which server and whether it works, as one button that opens the rest. It goes in a group, whose
 * title is its `label`. The state's symbol takes its colour, its word never does (adr-016 decision 8b).
 */
export const ConnectionCard = ({
  label,
  name,
  email,
  host,
  state,
  onPress,
}: {
  readonly label: string;
  readonly name: string;
  readonly email: string;
  /** The server's host name. */
  readonly host: string;
  readonly state: CardState;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  const narrow = useNarrow();
  const { icon, title, color } = cardState[state];
  return (
    <Control
      role="button"
      name={[label, name, host, spokenState(state)].join(', ')}
      onPress={onPress}
      radius={0}
      style={styles.card}
    >
      <View style={styles.row}>
        <View style={styles.facts}>
          <Person name={name} email={email} stacked={narrow} />
          <View style={[styles.line, { backgroundColor: colors.separator }]} />
          <View style={narrow ? styles.stacked : styles.server}>
            <View style={styles.host}>
              <Icon icon={Server} size={24} color="textPrimary" />
              <Text style={styles.words} lineBreakStrategyIOS="standard" textBreakStrategy="simple">
                {host}
              </Text>
            </View>
            <View style={styles.status}>
              {icon === 'busy' ? (
                <BusyIndicator size={20} color={color} />
              ) : (
                <Icon icon={icon} size={20} color={color} />
              )}
              <Text variant="subhead" color="textSecondary" style={styles.words}>
                {title}
              </Text>
            </View>
          </View>
        </View>
        <Icon icon={ChevronRight} size={20} color="textSecondary" />
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  card: { padding: space[4] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  facts: { flex: 1, gap: space[3] },
  line: { height: 1 },
  // A long host name takes a line of its own, with the status under it.
  server: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
  },
  stacked: { gap: space[2] },
  host: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexShrink: 1 },
  words: { flexShrink: 1 },
});
