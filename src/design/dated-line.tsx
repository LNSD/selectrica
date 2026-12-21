import { StyleSheet, View } from 'react-native';
import { TaskText, useBusyPhase } from './busy';
import { Icon } from './icon';
import { Clock } from './icons';
import { space } from './space';
import { Text } from './text';

/**
 * When the shown copy was loaded, and while a refresh runs past the short delay, its task text after it on the same
 * line, wrapping under it only when both do not fit. The load time never moves or hides (adr-015 decision 8b, G-17).
 */
export const DatedLine = ({
  loadTime,
  refreshing = false,
  taskText,
}: {
  readonly loadTime: string;
  readonly refreshing?: boolean;
  readonly taskText: string;
}) => {
  // The task text and its indicator join the line only from the short delay (G-17).
  const late = useBusyPhase(refreshing) === 'late';
  return (
    <View style={styles.line}>
      <View style={styles.part}>
        <Icon icon={Clock} size={16} color="textSecondary" />
        <Text variant="footnote" color="textSecondary">
          {loadTime}
        </Text>
      </View>
      {late ? (
        <View style={styles.part}>
          <TaskText late size={16} variant="footnote" text={taskText} />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[3] },
  part: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
