import { StyleSheet, View } from 'react-native';
import { type ComputerState, computerState } from './computer-card';
import { Icon } from './icon';
import { Panel } from './panel';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * Whether one computer is up, first on its screen: the state as a large mark and word, then its name, when it was last
 * seen, and what its state means.
 */
export const ComputerStatus = ({
  state,
  name,
  seen,
  effect,
}: {
  readonly state: ComputerState;
  readonly name: string;
  readonly seen?: string | undefined;
  /** What the state holds back, and what ends that. */
  readonly effect?: { readonly title: string; readonly body: string } | undefined;
}) => {
  const { colors } = useTheme();
  const { icon, color, word } = computerState[state];
  return (
    <Panel style={[styles.card, { borderLeftColor: colors[color] }]}>
      <View
        accessible
        accessibilityLabel={[word, name, seen, effect?.title, effect?.body]
          .filter((part) => part !== undefined)
          .join(', ')}
        testID="computer-status"
      >
        <View style={styles.state}>
          <Icon icon={icon} size={24} color={color} />
          <Text variant="title">{word}</Text>
        </View>
        <Text variant="headline">{name}</Text>
        {seen === undefined ? null : (
          <Text variant="footnote" color="textSecondary">
            {seen}
          </Text>
        )}
        {effect === undefined ? null : (
          <View style={[styles.effect, { borderTopColor: colors.separator }]}>
            <Text variant="headline">{effect.title}</Text>
            <Text>{effect.body}</Text>
          </View>
        )}
      </View>
    </Panel>
  );
};

const styles = StyleSheet.create({
  card: { borderLeftWidth: 4 },
  state: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginBottom: space[1] },
  effect: { marginTop: space[3], paddingTop: space[3], borderTopWidth: 1 },
});
