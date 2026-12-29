import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Panel } from './panel';
import { space } from './space';
import { Text, useTextScale } from './text';

/**
 * A few numbers under their labels, all on one line (adr-016 decision 8b). Where the screen is narrow, or the text large,
 * each has a line of its own instead. A screen reader reads a tile as one.
 */
export const StatTiles = ({
  tiles,
}: {
  readonly tiles: ReadonlyArray<{ readonly label: string; readonly value: string }>;
}) => {
  const { width } = useWindowDimensions();
  const textScale = useTextScale();
  const stacked = width < leastWidth * textScale;
  return (
    <View testID="stat-tiles" style={[styles.tiles, stacked ? undefined : styles.together]}>
      {tiles.map(({ label, value }) => (
        <Panel key={label} style={stacked ? undefined : styles.share}>
          <View accessible accessibilityLabel={`${label}, ${value}`}>
            <Text variant="footnote" color="textSecondary">
              {label}
            </Text>
            <Text variant="heading" role="none">
              {value}
            </Text>
          </View>
        </Panel>
      ))}
    </View>
  );
};

/** The narrowest screen three tiles stand side by side on, at the default text size. */
const leastWidth = 360;

const styles = StyleSheet.create({
  tiles: { gap: space[2] },
  together: { flexDirection: 'row' },
  share: { flex: 1 },
});
