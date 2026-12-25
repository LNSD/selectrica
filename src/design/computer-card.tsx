import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { CircleCheck, CloudOff, Monitor } from './icons';
import type { Member } from './palette';
import { Panel } from './panel';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** Whether a computer is up, as its card and the count tiles show it: a mark and a word, never the colour alone. */
export const computerState = {
  online: { icon: CircleCheck, color: 'idle', word: 'Online' },
  offline: { icon: CloudOff, color: 'offline', word: 'Offline' },
} as const satisfies {
  readonly [state: string]: {
    readonly icon: LucideIcon;
    readonly color: Member;
    readonly word: string;
  };
};

export type ComputerState = keyof typeof computerState;

export interface ComputerCardProps {
  readonly name: string;
  /** Whose it is, when that can be said. */
  readonly owner?: string | undefined;
  readonly state: ComputerState;
  /** When it was last seen, for one that is offline. */
  readonly seen?: string | undefined;
  /** In the order to show them. `version` is absent when the tool reports none. */
  readonly tools: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly version?: string | undefined;
  }>;
  /** What its agents are doing, in one line. */
  readonly agents: string;
}

/**
 * One computer: its name, owner and state, then each tool with its version, then its agents. It is one element under one
 * label, as a fact tile is.
 */
export const ComputerCard = ({ name, owner, state, seen, tools, agents }: ComputerCardProps) => {
  const { colors } = useTheme();
  const { icon, color, word } = computerState[state];
  const spoken = [
    name,
    owner,
    word,
    seen,
    ...tools.map((tool) =>
      tool.version === undefined ? tool.name : `${tool.name} ${tool.version}`,
    ),
    agents,
  ];
  return (
    <Panel>
      <View
        accessible
        accessibilityLabel={spoken.filter((part) => part !== undefined).join(', ')}
        testID={`computer ${name}`}
        style={styles.card}
      >
        <View style={styles.top}>
          <View style={[styles.who, styles.fill]}>
            <View style={[styles.symbol, { backgroundColor: colors.pressed }]}>
              <Icon icon={Monitor} size={24} color="textPrimary" />
            </View>
            <View style={styles.fill}>
              <Text variant="headline">{name}</Text>
              {owner === undefined ? null : (
                <Text variant="footnote" color="textSecondary">
                  {owner}
                </Text>
              )}
            </View>
          </View>
          <View style={styles.state}>
            <Icon icon={icon} size={20} color={color} />
            <Text variant="subhead">{word}</Text>
          </View>
        </View>
        {/* On its own line: beside the name, a day and a time would leave the name too little room. */}
        {seen === undefined ? null : (
          <Text variant="footnote" color="textSecondary">
            {seen}
          </Text>
        )}
        <View style={[styles.tools, { borderColor: colors.separator }]}>
          {tools.map((tool) => (
            <View key={tool.id} style={styles.tool}>
              <Text variant="subhead">{tool.name}</Text>
              {tool.version === undefined ? null : (
                <Text variant="subhead" color="textSecondary">
                  {tool.version}
                </Text>
              )}
            </View>
          ))}
        </View>
        <Text variant="subhead" color="textSecondary">
          {agents}
        </Text>
      </View>
    </Panel>
  );
};

const styles = StyleSheet.create({
  card: { minHeight: minimumTarget, gap: space[3] },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  who: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  fill: { flex: 1 },
  symbol: {
    width: minimumTarget,
    height: minimumTarget,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  state: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  tools: { gap: space[2], paddingVertical: space[3], borderTopWidth: 1, borderBottomWidth: 1 },
  // A long name takes the line, and its version the next one, at the left.
  tool: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: space[3],
  },
});
