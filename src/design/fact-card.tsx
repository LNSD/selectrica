import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Panel } from './panel';
import { minimumTarget, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

interface Facts {
  readonly facts: ReadonlyArray<{
    readonly label: string;
    readonly value: string;
    /** A small symbol before the value, such as a `RuntimeMark`. */
    readonly mark?: ReactNode;
  }>;
}

/** Facts in one card, each a label and its value on one line, with a separator between them. */
export const FactCard = ({ facts }: Facts) => (
  <Panel style={styles.card}>
    <FactRows facts={facts} />
  </Panel>
);

/** The rows of a `FactCard`, for a `Group` that gives them their title and container. */
export const FactRows = ({ facts }: Facts) => {
  const { colors } = useTheme();
  return (
    <View style={styles.rows}>
      {facts.map(({ label, value, mark }, index) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${value}`}
          style={[
            styles.fact,
            index === 0 ? undefined : [styles.next, { borderTopColor: colors.separator }],
          ]}
        >
          <Text variant="subhead" color="textSecondary">
            {label}
          </Text>
          <View style={styles.value}>
            {mark}
            <Text variant="subhead" style={styles.words}>
              {value}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { padding: 0 },
  // The separators reach the card's trailing edge, so each fact holds its own padding.
  rows: { paddingLeft: space[4] },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: minimumTarget,
    paddingVertical: space[2],
    paddingRight: space[4],
  },
  next: { borderTopWidth: StyleSheet.hairlineWidth },
  value: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space[2],
  },
  words: { flexShrink: 1, textAlign: 'right' },
});
