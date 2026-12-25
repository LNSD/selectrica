import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight, CircleCheck, CircleQuestionMark, CloudOff, Monitor } from './icons';
import type { Member } from './palette';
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

/** A tool's own state, which may be one the app does not know. */
export const toolState = {
  ...computerState,
  unknown: { icon: CircleQuestionMark, color: 'offline', word: 'Unknown' },
} as const;

export type ToolState = keyof typeof toolState;

/** The state of a computer or of one of its tools: its mark, then its word. */
export const StateLabel = ({ state }: { readonly state: ToolState }) => (
  <View style={styles.state}>
    <Icon icon={toolState[state].icon} size={20} color={toolState[state].color} />
    <Text variant="subhead">{toolState[state].word}</Text>
  </View>
);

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
  readonly onPress: () => void;
}

/**
 * One computer: its name, owner and state, then each tool with its version, then its agents. The whole card is a button
 * that opens it.
 */
export const ComputerCard = ({
  name,
  owner,
  state,
  seen,
  tools,
  agents,
  onPress,
}: ComputerCardProps) => {
  const { colors } = useTheme();
  const spoken = [
    name,
    owner,
    computerState[state].word,
    seen,
    ...tools.map((tool) =>
      tool.version === undefined ? tool.name : `${tool.name} ${tool.version}`,
    ),
    agents,
  ];
  return (
    <Control
      role="button"
      name={spoken.filter((part) => part !== undefined).join(', ')}
      testID={`computer ${name}`}
      onPress={onPress}
      radius={radius.control}
      style={[styles.card, { backgroundColor: colors.raised, borderColor: colors.separator }]}
    >
      <View style={styles.parts}>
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
          <StateLabel state={state} />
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
        <View style={styles.agents}>
          <Text variant="subhead" color="textSecondary" style={styles.fill}>
            {agents}
          </Text>
          <Icon icon={ChevronRight} size={20} color="textSecondary" />
        </View>
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  card: { padding: space[3], borderWidth: 1 },
  parts: { gap: space[3] },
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
  agents: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  tools: { gap: space[2], paddingVertical: space[3], borderTopWidth: 1, borderBottomWidth: 1 },
  // A long name takes the line, and its version the next one, at the left.
  tool: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: space[3],
  },
});
