import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight, FileText } from './icons';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * One file in a card of them, by its whole path, which opens it. The rows of a card are drawn one by one, so a list of
 * hundreds needs only those on screen: `first` and `last` round its corners.
 */
export const FileRow = ({
  path,
  first,
  last,
  onPress,
}: {
  readonly path: string;
  readonly first: boolean;
  readonly last: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.raised, borderColor: colors.separator },
        first ? styles.first : undefined,
        last ? styles.last : undefined,
      ]}
    >
      <Control role="button" name={path} onPress={onPress} radius={0} style={styles.row}>
        <View style={styles.line}>
          <Icon icon={FileText} size={20} color="textSecondary" />
          <Text variant="code" style={styles.path}>
            {path}
          </Text>
          <Icon icon={ChevronRight} size={20} color="textSecondary" />
        </View>
      </Control>
      {last ? null : <View style={[styles.separator, { backgroundColor: colors.separator }]} />}
    </View>
  );
};

const styles = StyleSheet.create({
  // A pressed row is clipped to the corners.
  card: { borderLeftWidth: 1, borderRightWidth: 1, overflow: 'hidden' },
  first: {
    borderTopWidth: 1,
    borderTopLeftRadius: radius.control,
    borderTopRightRadius: radius.control,
  },
  last: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: radius.control,
    borderBottomRightRadius: radius.control,
  },
  row: { paddingVertical: space[3], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  path: { flex: 1 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space[12] },
});
