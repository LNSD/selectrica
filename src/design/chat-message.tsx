import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { Clock } from './icons';
import { TextAction } from './link';
import { type NameOf, WrittenText } from './markdown';
import { Quoted } from './quote';
import { radius, space } from './space';
import { agentStatus } from './status';
import { Text } from './text';
import { useTheme } from './theme';

/** A passage in a message that was sent, and what the person said of it. */
export interface SentQuote {
  readonly excerpt: string;
  readonly isCode: boolean;
  readonly note: string;
}

/**
 * What a person wrote, as they wrote it, on a fill at the right, under each passage they quoted with its note. Its line
 * says who and when, over it.
 */
export const PersonMessage = ({
  line,
  text,
  quotes = [],
  isWaiting = false,
  nameOf,
}: {
  readonly line: string;
  /** Undefined when nothing was written, as with a file alone. */
  readonly text: string | undefined;
  readonly quotes?: ReadonlyArray<SentQuote>;
  /** Whether the agent has not taken it up, which a clock and a dashed outline in place of the fill show. */
  readonly isWaiting?: boolean;
  readonly nameOf: NameOf;
}) => {
  const { colors } = useTheme();
  return (
    <View style={styles.person}>
      <View style={styles.line}>
        {isWaiting ? <Icon icon={Clock} size={16} color="textSecondary" /> : null}
        <Text variant="footnote" color="textSecondary" style={styles.words}>
          {line}
        </Text>
      </View>
      {text === undefined && quotes.length === 0 ? null : (
        <View
          style={[
            styles.bubble,
            isWaiting
              ? [styles.waiting, { borderColor: colors.controlOutline }]
              : { backgroundColor: colors.pressed },
          ]}
        >
          {quotes.map(({ excerpt, isCode, note }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the quotes of a message that was sent never move
            <Fragment key={index}>
              <Quoted text={excerpt} isCode={isCode} />
              <WrittenText text={note} nameOf={nameOf} />
            </Fragment>
          ))}
          {quotes.length === 0 || text === undefined ? null : (
            <View style={[styles.rule, { backgroundColor: colors.separator }]} />
          )}
          {text === undefined ? null : <WrittenText text={text} nameOf={nameOf} />}
        </View>
      )}
    </View>
  );
};

/** Under a person's message that waits: what can be done to it, and what there is to say of it. */
export const WaitingFoot = ({
  note,
  actions,
}: {
  readonly note: string | undefined;
  readonly actions: ReadonlyArray<{
    readonly label: string;
    readonly onPress: () => void;
    readonly disabled: boolean;
  }>;
}) => (
  <View style={styles.foot}>
    {note === undefined ? null : (
      <Text variant="footnote" color="textSecondary">
        {note}
      </Text>
    )}
    <View style={styles.actions}>
      {actions.map((action) => (
        <TextAction key={action.label} {...action} />
      ))}
    </View>
  </View>
);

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
    gap: space[2],
  },
  waiting: { borderWidth: 1, borderStyle: 'dashed' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  foot: { alignItems: 'flex-end', paddingTop: space[1], paddingLeft: space[8] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[3] },
  rule: { height: StyleSheet.hairlineWidth },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingTop: space[6] },
  note: { flexDirection: 'row', alignItems: 'center', gap: space[1], paddingTop: space[2] },
  words: { flexShrink: 1 },
});
