import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronDown, ChevronRight } from './icons';
import { radius, space } from './space';
import { Text } from './text';

/** The heading of what is folded away at the end of a list, and how much there is of it. A tap opens it in place, and another closes it. */
export const FoldHeading = ({
  title,
  count,
  isOpen,
  onPress,
}: {
  readonly title: string;
  readonly count: number;
  readonly isOpen: boolean;
  readonly onPress: () => void;
}) => (
  <Control
    role="button"
    name={`${title}, ${count}`}
    expanded={isOpen}
    onPress={onPress}
    radius={radius.control}
    style={styles.row}
  >
    <View style={styles.line}>
      <Text variant={isOpen ? 'headline' : 'body'} style={styles.title}>
        {title}
      </Text>
      <Text variant="subhead" color="textSecondary">
        {count}
      </Text>
      <Icon icon={isOpen ? ChevronDown : ChevronRight} size={20} color="textSecondary" />
    </View>
  </Control>
);

/** The last row of an open fold, which brings more of what it holds: "Show 10 more". */
export const FoldMore = ({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <Control role="button" name={label} onPress={onPress} radius={radius.control} style={styles.row}>
    <Text variant="headline">{label}</Text>
  </Control>
);

const styles = StyleSheet.create({
  // A pressed one reaches as far past its words as a row of the list does.
  row: { marginHorizontal: -space[2], paddingHorizontal: space[2], paddingVertical: space[2] },
  line: { flexDirection: 'row', alignItems: 'center', columnGap: space[3] },
  title: { flex: 1 },
});
