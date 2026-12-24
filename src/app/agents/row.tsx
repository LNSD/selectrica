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
import { agentRowName } from './messages';
import { agentWord } from './word';

/**
 * One agent, which opens its detail: its avatar at the top of the row, then its name and its description, each on one
 * line, and its status as a symbol and a word. A screen reader meets one button with all of it.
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
  const description = (agent.description ?? '').replace(/\s+/g, ' ').trim();
  return (
    <Control
      ref={ref}
      testID={`agent ${agent.name}`}
      role="button"
      name={agentRowName(agent.name, agentStatus[word].word, description)}
      onPress={onPress}
      radius={0}
      style={styles.row}
    >
      <View style={[styles.line, { borderBottomColor: colors.separator }]}>
        <View style={styles.avatar}>
          <AgentAvatar agent={agent} size="row" />
        </View>
        <View style={styles.text}>
          <Text variant="headline" numberOfLines={1}>
            {agent.name}
          </Text>
          {description === '' ? null : (
            <Text variant="subhead" color="textSecondary" numberOfLines={1}>
              {description}
            </Text>
          )}
          <StatusLabel status={word} />
        </View>
        <Icon icon={ChevronRight} size={20} color="textSecondary" />
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  // Reaches the screen's edges, past the padding of the page, so the pressed fill does too.
  row: { marginHorizontal: -space[4], paddingHorizontal: space[4] },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: { alignSelf: 'flex-start' },
  text: { flex: 1 },
});
