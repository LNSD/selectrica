import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ArrowUpLeft } from './icons';
import { LineBox } from './line-box';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** Messages a person may write next, under the last reply. A tap reports one; it sends nothing, as its arrow says. */
export const FollowUps = ({
  title,
  labels,
  onChoose,
}: {
  readonly title: string;
  readonly labels: ReadonlyArray<string>;
  readonly onChoose: (index: number) => void;
}) => {
  const { colors } = useTheme();
  return (
    <View style={styles.list}>
      <Text variant="footnote" color="textSecondary">
        {title}
      </Text>
      {labels.map((label, index) => (
        <Control
          // biome-ignore lint/suspicious/noArrayIndexKey: two of them can say the same, and none moves
          key={index}
          role="button"
          name={label}
          onPress={() => onChoose(index)}
          radius={radius.control}
          style={[styles.box, { borderColor: colors.controlOutline }]}
        >
          <View style={styles.line}>
            <Text variant="subhead" style={styles.words}>
              {label}
            </Text>
            <LineBox variant="subhead">
              <Icon icon={ArrowUpLeft} size={16} color="textSecondary" />
            </LineBox>
          </View>
        </Control>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  list: { gap: space[2], paddingTop: space[4] },
  box: { alignSelf: 'stretch', borderWidth: 1, paddingHorizontal: space[3] },
  line: { flexDirection: 'row', gap: space[2], paddingVertical: space[2] },
  words: { flex: 1 },
});
