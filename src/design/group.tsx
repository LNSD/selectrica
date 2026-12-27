import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Panel } from './panel';
import { space } from './space';
import { Text } from './text';

/** Rows about one subject, in an outlined container, under its short title when it has one. */
export const Group = ({
  title,
  children,
}: {
  readonly title?: string;
  readonly children: ReactNode;
}) => (
  <View>
    {title === undefined ? null : (
      <Text variant="subhead" color="textSecondary" style={styles.title}>
        {title}
      </Text>
    )}
    <Panel style={styles.container}>{children}</Panel>
  </View>
);

const styles = StyleSheet.create({
  // In line with the words of the rows below.
  title: { marginBottom: space[2], marginHorizontal: space[4] },
  // Rows reach the edges and bring their own padding; a pressed one is clipped to the corners.
  container: { padding: 0, overflow: 'hidden' },
});
