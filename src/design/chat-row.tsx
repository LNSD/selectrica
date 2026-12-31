import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { MoreButton } from './icon-button';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * One conversation, read as one: its title, who it is with and when it was last active, and how many replies are unread,
 * which a filled mark and a heavier title tell. It opens the conversation, and `more` beside it what can be done to it.
 */
export const ChatRow = ({
  avatar,
  title,
  who,
  when,
  unread,
  last,
  onPress,
  more,
}: {
  /** Decoration before the words, 40 points wide. */
  readonly avatar: ReactNode;
  readonly title: string;
  readonly who: string;
  readonly when: string | undefined;
  /** How many replies are unread, and the same in words; undefined with none. */
  readonly unread: { readonly number: number; readonly words: string } | undefined;
  /** The last of its group, which no line parts from what follows. */
  readonly last: boolean;
  readonly onPress: () => void;
  readonly more?: { readonly name: string; readonly onPress: () => void };
}) => {
  const { colors } = useTheme();
  const said = [title, unread?.words, who, when].filter((part) => part !== undefined);
  return (
    <View
      style={[
        styles.whole,
        { backgroundColor: colors.raised },
        last
          ? undefined
          : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
      ]}
    >
      <Control
        role="button"
        name={said.join(', ')}
        onPress={onPress}
        radius={0}
        style={[styles.row, more && styles.besideMore]}
      >
        <View style={styles.line}>
          {avatar}
          <View style={styles.words}>
            <Text variant={unread === undefined ? 'body' : 'headline'} numberOfLines={2}>
              {title}
            </Text>
            <View style={styles.below}>
              <Text variant="footnote" color="textSecondary">
                {who}
              </Text>
              {when === undefined ? null : (
                <Text variant="footnote" color="textSecondary">
                  {when}
                </Text>
              )}
            </View>
          </View>
          {unread === undefined ? null : (
            <View style={[styles.mark, { backgroundColor: colors.primaryFill }]}>
              <Text variant="footnote" color="primaryLabel">
                {unread.number > 99 ? '99+' : unread.number}
              </Text>
            </View>
          )}
        </View>
      </Control>
      {more && (
        <View>
          <MoreButton {...more} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  whole: { flexDirection: 'row', alignItems: 'center' },
  row: { flex: 1, paddingVertical: space[3], paddingHorizontal: space[4] },
  besideMore: { paddingRight: space[1] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  words: { flex: 1 },
  // The time goes under the name where both do not fit.
  below: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
  mark: {
    minWidth: space[6],
    paddingHorizontal: space[2],
    borderRadius: radius.tile,
    alignItems: 'center',
  },
});
