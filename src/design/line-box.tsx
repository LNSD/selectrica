import type { ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { type TextStyleName, useLineHeight } from './text';

/**
 * Holds a symbol that stands beside the first line of a text, centred on that line at every text size. A symbol taller
 * than the line reaches out of it by as much above as below.
 */
export const LineBox = ({
  variant,
  lines = 1,
  style,
  children,
}: {
  /** The style of the text it stands beside. */
  readonly variant: TextStyleName;
  /** How many lines it is centred on. */
  readonly lines?: number;
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) => {
  const lineHeight = useLineHeight();
  return (
    <View style={[styles.box, { height: lines * lineHeight(variant) }, style]}>{children}</View>
  );
};

const styles = StyleSheet.create({ box: { justifyContent: 'center' } });
