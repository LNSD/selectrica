import { type DimensionValue, StyleSheet, View } from 'react-native';
import { radius, space } from './space';
import { type TextStyleName, textStyles } from './text';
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
    <View style={[styles.line, { height: textStyles[variant].lineHeight }]}>
      <View style={[styles.bar, { width, backgroundColor: colors.selected }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  line: { justifyContent: 'center' },
  bar: { height: space[3], borderRadius: radius.tile },
});
