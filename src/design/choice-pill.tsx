import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AgentMark } from './avatar';
import { Control } from './control';
import { Icon } from './icon';
import { X } from './icons';
import { pillLook } from './reference';
import { agentText } from './reference-text';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** The agent a pill stands for, drawn as a `Reference` to it is. */
interface Agent {
  readonly emoji?: string | undefined;
  readonly image?: string | undefined;
}

/** The name as the pill writes it: an agent's as a reference does, and other words as they are. */
const wordsOf = (label: string, agent: Agent | undefined) =>
  agent === undefined ? label : agentText(label).cut;

/**
 * One choice of `ChoiceChips`, drawn as a reference to an agent, or as words alone for one that stands for none. The
 * chosen one is told by its fill, so choosing changes no size. Its target is 48 high round a pill that is lower, and ends
 * where the pill does at the sides, so a tap between two chooses neither.
 */
export const ChoicePill = ({
  label,
  agent,
  chosen,
  onChoose,
  disabled = false,
}: {
  readonly label: string;
  readonly agent?: Agent | undefined;
  readonly chosen: boolean;
  /** A tap on the chosen one changes nothing. */
  readonly onChoose: () => void;
  readonly disabled?: boolean;
}) => {
  const { colors } = useTheme();
  const isOff = disabled && !chosen;
  return (
    <Control
      role="radio"
      name={label}
      checked={chosen}
      disabled={disabled}
      onPress={() => {
        if (!chosen) onChoose();
      }}
      pressedFill={chosen ? 'primaryPressed' : 'selected'}
      pressedOutline={chosen ? 'primaryLabel' : 'controlOutline'}
      pressedOutlineWidth={1}
      radius={radius.tile}
      style={styles.target}
      face={[
        pillLook.box(agent !== undefined),
        { backgroundColor: chosen ? colors.primaryFill : isOff ? undefined : colors.selected },
      ]}
    >
      {isOff ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.off, { borderColor: colors.controlOutline }]}
        />
      ) : null}
      <Line
        label={wordsOf(label, agent)}
        agent={agent}
        color={chosen ? 'primaryLabel' : isOff ? 'textDisabled' : 'textPrimary'}
      />
    </Control>
  );
};

/** What a list is narrowed to, in the same pill. A tap anywhere on it takes that away, which `name` says. */
export const RemovablePill = ({
  label,
  name,
  agent,
  onRemove,
}: {
  readonly label: string;
  readonly name: string;
  readonly agent?: Agent | undefined;
  readonly onRemove: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name={name}
      onPress={onRemove}
      pressedFill="selected"
      pressedOutline="controlOutline"
      pressedOutlineWidth={1}
      radius={radius.tile}
      style={styles.target}
      face={[pillLook.box(agent !== undefined), { backgroundColor: colors.selected }]}
    >
      <Line label={wordsOf(label, agent)} agent={agent} color="textPrimary">
        <View style={styles.cross}>
          <Icon icon={X} size={16} color="textPrimary" />
        </View>
      </Line>
    </Control>
  );
};

const Line = ({
  label,
  agent,
  color,
  children,
}: {
  readonly label: string | undefined;
  readonly agent: Agent | undefined;
  readonly color: 'textPrimary' | 'textDisabled' | 'primaryLabel';
  readonly children?: ReactNode;
}) => (
  <View style={pillLook.line}>
    {agent === undefined ? null : (
      <View style={pillLook.mark}>
        <AgentMark {...agent} color={color === 'primaryLabel' ? color : 'textSecondary'} />
      </View>
    )}
    <Text variant="footnoteStrong" color={color} numberOfLines={1} style={pillLook.name}>
      {label}
    </Text>
    {children}
  </View>
);

const styles = StyleSheet.create({
  // The pill stands in the middle of its target, which is no wider than it.
  target: { maxWidth: '100%', alignItems: 'center' },
  off: { borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.tile },
  cross: { marginLeft: space[1] },
});
