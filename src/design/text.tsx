import { Text as NativeText, type TextProps } from 'react-native';
import type { TextColor } from './palette';
import { useTheme } from './theme';

// Inter in ten named styles (adr-016 decision 5). The font files are bundled at build time by the expo-font plugin, so no screen is ever drawn in another face first.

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
  footnoteStrong: { fontFamily: family.bold, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: family.medium, fontSize: 12, lineHeight: 16 },
} as const;

export type TextStyleName = keyof typeof textStyles;

export const Text = ({
  variant = 'body',
  color = 'textPrimary',
  style,
  ...props
}: TextProps & { readonly variant?: TextStyleName; readonly color?: TextColor }) => {
  const { colors } = useTheme();
  return (
    <NativeText
      {...props}
      role={variant === 'title' || variant === 'heading' ? 'heading' : props.role}
      style={[textStyles[variant], { color: colors[color] }, style]}
    />
  );
};
