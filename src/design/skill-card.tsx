import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import { LineBox } from './line-box';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

export interface SkillCardProps {
  readonly name: string;
  /** What it is for, drawn on two lines at most; absent when nobody wrote it. */
  readonly description?: string | undefined;
  /** The agents to name, each with its picture, then how many more there are; or what to say in their place. */
  readonly usedBy:
    | {
        readonly agents: ReadonlyArray<{
          readonly id: string;
          readonly name: string;
          readonly picture: ReactNode;
        }>;
        readonly more: number;
      }
    | string;
  readonly onPress: () => void;
  /** Draws it as it looks in that state, for the catalogue. */
  readonly heldAs?: 'pressed' | 'focused';
}

/**
 * One skill: its whole name, what it is for, then the agents that use it. The whole card is one button that opens it; the
 * agents in it are no targets of their own.
 */
export const SkillCard = ({ name, description, usedBy, onPress, heldAs }: SkillCardProps) => {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const users =
    typeof usedBy === 'string'
      ? usedBy
      : `Used by ${usedBy.agents.map((agent) => agent.name).join(', ')}${usedBy.more > 0 ? ` and ${usedBy.more} more` : ''}`;
  return (
    <Control
      role="button"
      name={[name, description?.replace(/\.$/, ''), users]
        .filter((part) => part !== undefined)
        .join('. ')}
      testID={`skill ${name}`}
      onPress={onPress}
      onFocusChange={setFocused}
      heldPressed={heldAs === 'pressed'}
      radius={radius.control}
      style={[styles.card, { backgroundColor: colors.raised, borderColor: colors.separator }]}
    >
      {focused || heldAs === 'focused' ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.focus, { borderColor: colors.textPrimary }]}
        />
      ) : null}
      <View style={styles.parts}>
        <View style={styles.top}>
          <View style={styles.words}>
            <Text variant="headline">{name}</Text>
            {description === undefined ? null : (
              <Text variant="subhead" color="textSecondary" numberOfLines={2}>
                {description}
              </Text>
            )}
          </View>
          <LineBox variant="headline">
            <Icon icon={ChevronRight} size={20} color="textSecondary" />
          </LineBox>
        </View>
        {typeof usedBy === 'string' ? (
          <Text variant="subhead" color="textSecondary">
            {usedBy}
          </Text>
        ) : (
          <View style={styles.agents}>
            {usedBy.agents.map(({ id, name, picture }) => (
              <View key={id} style={styles.agent}>
                {picture}
                <Text variant="subhead" style={styles.agentName}>
                  {name}
                </Text>
              </View>
            ))}
            {usedBy.more > 0 ? (
              <Text variant="subhead" color="textSecondary">{`+${usedBy.more} more`}</Text>
            ) : null}
          </View>
        )}
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1 },
  focus: { borderWidth: 2, borderRadius: radius.control },
  parts: { padding: space[3], gap: space[2] },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  words: { flex: 1 },
  agents: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space[3],
    rowGap: space[1],
  },
  // A long name wraps beside its picture, never cut.
  agent: { flexDirection: 'row', alignItems: 'center', gap: space[2], maxWidth: '100%' },
  agentName: { flexShrink: 1 },
});
