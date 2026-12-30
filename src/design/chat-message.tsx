import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { WrittenText } from './markdown';
import type { Reference } from './reference-address';
import { radius, space } from './space';
import { agentStatus } from './status';
import { Text } from './text';
import { useTheme } from './theme';

/** What a person wrote, as they wrote it, on a fill at the right. Its line says who and when, over it. */
export const PersonMessage = ({
  line,
  text,
  chip,
}: {
  readonly line: string;
  /** Undefined when nothing was written, as with a file alone. */
  readonly text: string | undefined;
  /** Draws a reference in it as its chip. */
  readonly chip: (reference: Reference) => ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <View style={styles.person}>
      <Text variant="footnote" color="textSecondary">
        {line}
      </Text>
      {text === undefined ? null : (
        <View style={[styles.bubble, { backgroundColor: colors.pressed }]}>
          <WrittenText text={text} chip={chip} />
        </View>
      )}
    </View>
  );
};

/** Over an agent's reply, which takes the whole width under it: its picture, and a line that says who and when. */
export const AgentMessageHead = ({
  avatar,
  line,
}: {
  readonly avatar: ReactNode;
  readonly line: string;
}) => (
  <View style={styles.head}>
    {avatar}
    <Text variant="footnote" color="textSecondary" style={styles.words}>
      {line}
    </Text>
  </View>
);

/** A line about a message or between two: what cannot be shown here, that a reply failed, or that one is on its way. */
export const MessageNote = ({
  text,
  status,
}: {
  readonly text: string;
  /** Its symbol, for a reply that failed or is being written. */
  readonly status?: 'failed' | 'working';
}) => {
  const mark = status === undefined ? undefined : agentStatus[status];
  return (
    <View style={styles.note}>
      {mark === undefined ? null : <Icon icon={mark.icon} size={16} color={mark.color} />}
      <Text variant="footnote" color="textSecondary" style={styles.words}>
        {text}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  person: { alignItems: 'flex-end', gap: space[1], paddingTop: space[6], paddingLeft: space[8] },
  bubble: {
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderRadius: radius.control,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingTop: space[6] },
  note: { flexDirection: 'row', alignItems: 'center', gap: space[1], paddingTop: space[2] },
  words: { flexShrink: 1 },
});
