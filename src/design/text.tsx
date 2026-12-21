import { Text as NativeText, type TextProps, useWindowDimensions } from 'react-native';
import type { Member } from './palette';
import { useTheme } from './theme';

// Inter in nine named styles (adr-015 decision 5). Every style scales with the phone's text size with no cap. The
// font files are bundled at build time by the expo-font plugin, so no screen is ever drawn in another face first.

const family = {
  regular: 'Inter-Regular',
  medium: 'Inter-Medium',
  semibold: 'Inter-SemiBold',
  bold: 'Inter-Bold',
} as const;

export const textStyles = {
  title: { fontFamily: family.bold, fontSize: 28, lineHeight: 34 },
  heading: { fontFamily: family.semibold, fontSize: 22, lineHeight: 28 },
  headline: { fontFamily: family.semibold, fontSize: 17, lineHeight: 24 },
  body: { fontFamily: family.regular, fontSize: 17, lineHeight: 24 },
  labelLarge: { fontFamily: family.bold, fontSize: 19, lineHeight: 24 },
  label: { fontFamily: family.semibold, fontSize: 17, lineHeight: 24 },
  subhead: { fontFamily: family.medium, fontSize: 15, lineHeight: 20 },
  footnote: { fontFamily: family.regular, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: family.medium, fontSize: 12, lineHeight: 16 },
} as const;

export type TextStyleName = keyof typeof textStyles;

/**
 * Label large never goes below 19 (G-15): at a text size smaller than the default its size is divided by the
 * phone's scale, so it is drawn at 19, and from the default up it grows with Body.
 */
export const floored = (style: TextStyleName, fontScale: number) => {
  const base = textStyles[style];
  if (style !== 'labelLarge' || fontScale >= 1) return base;
  return { ...base, fontSize: base.fontSize / fontScale, lineHeight: base.lineHeight / fontScale };
};

export const Text = ({
  variant = 'body',
  color = 'textPrimary',
  style,
  ...props
}: TextProps & { readonly variant?: TextStyleName; readonly color?: Member }) => {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  return (
    <NativeText
      {...props}
      role={variant === 'title' || variant === 'heading' ? 'heading' : props.role}
      style={[floored(variant, fontScale), { color: colors[color] }, style]}
    />
  );
};
