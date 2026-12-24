import type { ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** The raised, outlined surface that sets a group of facts apart, under its title when it has one. */
export const Panel = ({
  title,
  style,
  children,
}: {
  readonly title?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.raised, borderColor: colors.separator },
        style,
      ]}
    >
      {title === undefined ? null : (
        <Text variant="subhead" color="textSecondary" style={styles.title}>
          {title}
        </Text>
      )}
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { padding: space[3], borderRadius: radius.control, borderWidth: 1 },
  title: { marginBottom: space[2] },
});
