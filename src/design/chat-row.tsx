import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control, type ControlProps } from './control';
import { Icon } from './icon';
import { CircleAlert, LoaderCircle, Pencil } from './icons';
import { LineBox } from './line-box';
import { useNarrow } from './narrow';
import type { Member } from './palette';
import { radius, space } from './space';
import { Text, useTextScale } from './text';
import { useTheme } from './theme';

/** What a conversation waits on, each with its one mark. */
const marks = {
  'not-sent': { icon: CircleAlert, color: 'failed' },
  working: { icon: LoaderCircle, color: 'working' },
  draft: { icon: Pencil, color: 'textSecondary' },
} as const satisfies {
  readonly [state: string]: { readonly icon: LucideIcon; readonly color: Member };
};

export type ChatMark = keyof typeof marks;

/** The text scale from which the time follows the agent's name, whatever the width of the phone. */
const largeText = 1.3;

/**
 * One conversation, read as one: its title, how many replies are unread, who it is with, what it waits on and when it was
 * last active. A filled mark and a heavier title tell of unread replies, and the state is told in words beside its mark. It
 * opens the conversation, and a long press what can be done to it, which a screen reader also finds as `actions`.
 */
export const ChatRow = ({
  picture,
  title,
  who,
  state,
  when,
  unread,
  onPress,
  hold,
  actions,
}: {
  /** Decoration before the name of the agent, as tall as its words. */
  readonly picture: ReactNode;
  readonly title: string;
  readonly who: string;
  readonly state?: { readonly mark: ChatMark; readonly words: string } | undefined;
  readonly when: string | undefined;
  /** How many replies are unread, and the same in words; undefined with none. */
  readonly unread: { readonly number: number; readonly words: string } | undefined;
} & Pick<ControlProps, 'onPress' | 'hold' | 'actions'>) => {
  const { colors } = useTheme();
  const scale = useTextScale();
  const isNarrow = useNarrow();
  const isStacked = isNarrow || scale >= largeText;
  const said = [title, unread?.words, who, state?.words, when].filter((part) => part !== undefined);
  const mark = state && marks[state.mark];
  return (
    <Control
      role="button"
      name={said.join(', ')}
      onPress={onPress}
      hold={hold}
      actions={actions}
      radius={radius.control}
      style={styles.row}
    >
      <View style={styles.line}>
        <Text
          variant={unread === undefined ? 'body' : 'headline'}
          numberOfLines={2}
          style={styles.grows}
        >
          {title}
        </Text>
        {when === undefined || isStacked ? null : (
          <LineBox variant="body">
            <Text variant="footnote" color="textSecondary">
              {when}
            </Text>
          </LineBox>
        )}
      </View>
      <View style={styles.line}>
        <LineBox variant="footnote">{picture}</LineBox>
        {isStacked ? (
          <Text variant="footnote" color="textSecondary" style={styles.grows}>
            {[who, state?.words, when].filter((part) => part !== undefined).join(between)}
          </Text>
        ) : (
          <View style={[styles.grows, styles.words]}>
            <Text variant="footnote" color="textSecondary" numberOfLines={1} style={styles.shrinks}>
              {who}
            </Text>
            {state === undefined ? null : (
              // Apart from the name, so that a long one is cut short and not the state.
              <Text variant="footnote" color="textSecondary">
                {between}
                {state.words}
              </Text>
            )}
          </View>
        )}
        {mark === undefined ? null : (
          <LineBox variant="footnote">
            <Icon icon={mark.icon} size={16} scale={scale} color={mark.color} />
          </LineBox>
        )}
        {unread === undefined ? null : (
          <View
            style={[
              styles.count,
              { minWidth: space[6] * scale, backgroundColor: colors.primaryFill },
            ]}
          >
            <Text variant="footnote" color="primaryLabel">
              {unread.number > 99 ? '99+' : unread.number}
            </Text>
          </View>
        )}
      </View>
    </Control>
  );
};

/** What parts the words of one line. */
const between = ' · ';

/** Conversations under one another, under their short title when they have one. Their words start where the page's do. */
export const ChatRows = ({
  title,
  children,
}: {
  readonly title?: string | undefined;
  readonly children: ReactNode;
}) => (
  <View>
    {title === undefined ? null : (
      <Text variant="subhead" color="textSecondary">
        {title}
      </Text>
    )}
    <View style={styles.rows}>{children}</View>
  </View>
);

/** How far a pressed row reaches past its words. */
const reach = space[2];

const styles = StyleSheet.create({
  rows: { marginHorizontal: -reach },
  row: { paddingVertical: space[2], paddingHorizontal: reach },
  line: { flexDirection: 'row', alignItems: 'flex-start', columnGap: space[2] },
  grows: { flex: 1 },
  words: { flexDirection: 'row' },
  shrinks: { flexShrink: 1 },
  count: { paddingHorizontal: space[2], borderRadius: radius.tile, alignItems: 'center' },
});
