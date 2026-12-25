import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from '../../design/control';
import { Icon } from '../../design/icon';
import { ChevronRight } from '../../design/icons';
import { space } from '../../design/space';
import { agentStatus, StatusLabel } from '../../design/status';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
import type { Kept } from '../../services/agents';
import { AgentAvatar } from './avatar';
import { setupOf } from './details';
import { agentRowName, effortText } from './messages';
import { agentWord } from './word';

/**
 * One agent, which opens its detail: its avatar, then its name with its status as a symbol and a word at the end of the
 * same line, and under them its model and effort. A long name or model is cut, so the status and the effort stay whole.
 * An agent with neither model nor effort has one line.
 */
export const AgentRow = ({
  agent,
  onPress,
  ref,
}: {
  readonly agent: Kept;
  readonly onPress: () => void;
  readonly ref: ComponentProps<typeof Control>['ref'];
}) => {
  const { colors } = useTheme();
  const word = agentWord(agent);
  const { model, effort } = setupOf(agent);
  return (
    <Control
      ref={ref}
      testID={`agent ${agent.name}`}
      role="button"
      name={agentRowName(agent.name, agentStatus[word].word, { model, effort })}
      onPress={onPress}
      radius={0}
      style={styles.row}
    >
      <View style={styles.line}>
        <AgentAvatar agent={agent} size="row" />
        <View style={[styles.text, { borderBottomColor: colors.separator }]}>
          <View style={styles.first}>
            <Text variant="headline" numberOfLines={1} style={styles.name}>
              {agent.name}
            </Text>
            <StatusLabel status={word} />
            <Icon icon={ChevronRight} size={20} color="textSecondary" />
          </View>
          <SetupLine model={model} effort={effort} />
        </View>
      </View>
    </Control>
  );
};

/** The model and the effort on one line, or nothing for an agent with neither. */
const SetupLine = ({ model, effort }: ReturnType<typeof setupOf>) => {
  if (model === undefined)
    return effort === undefined ? null : <Text variant="subhead">{effortText(effort)}</Text>;
  return (
    <View style={styles.setup}>
      <Text variant="subhead" color="textSecondary" numberOfLines={1} style={styles.model}>
        {model}
      </Text>
      {effort === undefined ? null : (
        <>
          <Text variant="subhead" color="textSecondary">
            ·
          </Text>
          <Text variant="subhead">{effort}</Text>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  // Reaches the screen's edges, past the padding of the page, so the pressed fill does too.
  row: { marginHorizontal: -space[4], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  // The separator starts at the name, past the avatar. A row of one line keeps the same padding around its avatar of 40.
  text: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    minHeight: space[12] + space[4],
    paddingVertical: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  first: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  name: { flex: 1 },
  setup: { flexDirection: 'row', gap: space[1] },
  model: { flexShrink: 1 },
});
