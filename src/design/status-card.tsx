import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Button } from './button';
import { connectionForm } from './connection-form';
import { Icon, type IconSize } from './icon';
import { RefreshButton } from './icon-button';
import { CircleAlert, CircleMinus, Clock } from './icons';
import { TextAction } from './link';
import type { Member } from './palette';
import { Panel } from './panel';
import { space } from './space';
import { connectionTitle } from './state-words';
import { Text } from './text';
import { useTheme } from './theme';

// The status card (adr-016 decision 8b): the one verdict on the connection, first on its screen, with why, the one
// next step and a quiet way out.

/** Each state's symbol, words and colour. */
export const cardState = {
  connected: { ...connectionForm.connected, color: 'idle' },
  'signed-out': { ...connectionForm['signed-out'], color: 'warning' },
  'phone-offline': { ...connectionForm['phone-offline'], color: 'warning' },
  'server-unreachable': { ...connectionForm['server-unreachable'], color: 'failed' },
  'server-problem': { ...connectionForm['server-problem'], color: 'failed' },
  'sign-in-not-checked': {
    icon: CircleAlert,
    title: connectionTitle['sign-in-not-checked'],
    color: 'warning',
  },
  'not-checked': { icon: CircleMinus, title: connectionTitle['not-checked'], color: 'offline' },
  checking: { icon: 'busy', title: connectionTitle.checking, color: 'working' },
} as const satisfies {
  readonly [S in keyof typeof connectionTitle]: {
    readonly icon: LucideIcon | 'busy';
    readonly title: string;
    readonly color: Member;
  };
};

export type CardState = keyof typeof cardState;

export interface StatusCardProps {
  readonly state: CardState;
  /** The server's host name. */
  readonly host: string;
  /** Who is signed in, such as "as Ada Moreno". */
  readonly who?: string;
  /** When the server was last reached. Shown in every state. */
  readonly reached: string;
  /** What failed and what to do next. */
  readonly cause?: { readonly title: string; readonly body: string };
  /** The one thing to do next. */
  readonly action?: {
    readonly label: string;
    readonly onPress: () => void;
    readonly busy?: boolean;
    readonly taskText?: string;
  };
  /** Another way on, quieter than `action` and under it, for when that does not help. Drawn only with an `action`. */
  readonly otherwise?: { readonly label: string; readonly onPress: () => void };
  /** The quiet control beside the time, where nothing needs doing. */
  readonly refresh?: {
    readonly name: string;
    readonly onPress: () => void;
    readonly busy: boolean;
  };
}

/** A state's symbol. Its shape tells the state too, never the colour alone. */
export const StateMark = ({
  state,
  size,
}: {
  readonly state: CardState;
  readonly size: IconSize;
}) => {
  const { icon, color } = cardState[state];
  return icon === 'busy' ? (
    <BusyIndicator size={size} color={color} />
  ) : (
    <Icon icon={icon} size={size} color={color} />
  );
};

/** A state's title as it is spoken after something else: "server unreachable". */
export const spokenState = (state: CardState) => {
  const words = cardState[state].title.replace('…', '');
  return words.charAt(0).toLowerCase() + words.slice(1);
};

/** The status in one line, as it is spoken: "multica.example.org, server unreachable, last reached today at 09:41". */
export const spokenStatus = ({
  state,
  host,
  reached,
}: Pick<StatusCardProps, 'state' | 'host' | 'reached'>) =>
  [host, spokenState(state), reached.charAt(0).toLowerCase() + reached.slice(1)].join(', ');

export const StatusCard = ({
  state,
  host,
  who,
  reached,
  cause,
  action,
  otherwise,
  refresh,
}: StatusCardProps) => {
  const { colors } = useTheme();
  const { title, color } = cardState[state];
  return (
    <Panel style={[styles.card, { borderLeftColor: colors[color] }]}>
      <View style={styles.top}>
        <View
          accessible
          accessibilityLabel={spokenStatus({ state, host, reached })}
          testID="connection-status"
          style={styles.words}
        >
          <View style={styles.title}>
            <StateMark state={state} size={24} />
            <Text variant="heading" style={styles.words}>
              {title}
            </Text>
          </View>
          <Text variant="headline" lineBreakStrategyIOS="standard" textBreakStrategy="simple">
            {host}
          </Text>
          {who === undefined ? null : <Text variant="subhead">{who}</Text>}
          <View style={styles.reached}>
            <Icon icon={Clock} size={16} color="textSecondary" />
            <Text variant="footnote" color="textSecondary" style={styles.words}>
              {reached}
            </Text>
          </View>
        </View>
        {refresh === undefined ? null : (
          <View style={styles.refresh}>
            <RefreshButton {...refresh} />
          </View>
        )}
      </View>
      {cause === undefined ? null : (
        <View style={[styles.cause, { borderTopColor: colors.separator }]}>
          <Text variant="headline">{cause.title}</Text>
          <Text>{cause.body}</Text>
        </View>
      )}
      {action === undefined ? null : (
        <View style={styles.action}>
          <Button kind="primary" {...action} />
          {otherwise === undefined ? null : (
            <View style={styles.otherwise}>
              <TextAction {...otherwise} />
            </View>
          )}
        </View>
      )}
    </Panel>
  );
};

const styles = StyleSheet.create({
  card: { borderLeftWidth: 4 },
  top: { flexDirection: 'row', gap: space[2] },
  // Centred on the time, the last line, with its padding over the card's.
  refresh: { alignSelf: 'flex-end', margin: -space[3], marginBottom: -space[4] },
  words: { flex: 1 },
  title: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginBottom: space[1] },
  reached: { flexDirection: 'row', alignItems: 'center', gap: space[1], marginTop: space[1] },
  cause: { marginTop: space[3], paddingTop: space[3], borderTopWidth: 1 },
  action: { marginTop: space[3] },
  otherwise: { marginTop: space[2] },
});
