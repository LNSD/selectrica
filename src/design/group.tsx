import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** Rows that belong together, in an outlined container, under a short title when they need one. */
export const Group = ({
  title,
  children,
}: {
  readonly title?: string;
  readonly children: ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <View>
      {title === undefined ? null : (
        <Text variant="subhead" color="textSecondary" style={styles.title}>
          {title}
        </Text>
      )}
      <View
        style={[
          styles.container,
          { backgroundColor: colors.raised, borderColor: colors.separator },
        ]}
      >
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // In line with the words of the rows below.
  title: { marginBottom: space[2], marginHorizontal: space[4] },
  // Clips the pressed fill of a row to the corners.
  container: { borderRadius: radius.control, borderWidth: 1, overflow: 'hidden' },
});
