import { StyleSheet, View } from 'react-native';
import { space } from './space';
import { StateMark } from './status-card';
import { Text } from './text';

/** How a sign-in stands, marked with the symbol and colour the status card gives the same state. */
export type SignInMark = 'connected' | 'sign-in-not-checked' | 'signed-out';

/** A row that tells one state, read as one: its mark, what it is, and a line about it. It opens nothing. */
export const StateRow = ({
  mark,
  title,
  line,
}: {
  readonly mark: SignInMark;
  readonly title: string;
  readonly line?: string | undefined;
}) => (
  <View
    accessible
    accessibilityLabel={line === undefined ? title : `${title}, ${line}`}
    style={styles.row}
  >
    <StateMark state={mark} size={24} />
    <View style={styles.words}>
      <Text variant="headline">{title}</Text>
      {line === undefined ? null : (
        <Text variant="subhead" color="textSecondary">
          {line}
        </Text>
      )}
    </View>
  </View>
);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[3],
    paddingHorizontal: space[4],
  },
  words: { flex: 1 },
});
