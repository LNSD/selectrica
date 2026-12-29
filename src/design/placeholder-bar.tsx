import { type DimensionValue, StyleSheet, View } from 'react-native';
import { LineBox } from './line-box';
import { radius, space } from './space';
import type { TextStyleName } from './text';
import { useTheme } from './theme';

/**
 * A bar where words will stand while they load, as tall as a line of their style so nothing moves when they arrive. What
 * loads is said by the part that holds it.
 */
export const PlaceholderBar = ({
  width,
  variant,
}: {
  readonly width: DimensionValue;
  readonly variant: TextStyleName;
}) => {
  const { colors } = useTheme();
  return (
    <LineBox variant={variant}>
      <View style={[styles.bar, { width, backgroundColor: colors.selected }]} />
    </LineBox>
  );
};

const styles = StyleSheet.create({
  bar: { height: space[3], borderRadius: radius.tile },
});
