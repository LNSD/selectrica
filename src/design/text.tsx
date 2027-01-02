import { createContext, type ReactNode, useContext, useMemo } from 'react';
import {
  Text as NativeText,
  Platform,
  type TextProps,
  type TextStyle,
  useWindowDimensions,
} from 'react-native';
import type { TextColor } from './palette';
import { useTheme } from './theme';

// Twelve named styles (adr-016 decision 5): eleven in Inter or in the phone's own font, as the person prefers, and one in the
// phone's own monospaced face, for code and paths. The files of Inter are bundled at build time by the expo-font plugin,
// so no screen is ever drawn in another face first.

type Face = Pick<TextStyle, 'fontFamily' | 'fontWeight'>;

/** The four weights in each font. Every file of Inter is a family of its own, and the phone's font is the one with none. */
const faces = {
  inter: {
    regular: { fontFamily: 'Inter-Regular' },
    medium: { fontFamily: 'Inter-Medium' },
    semibold: { fontFamily: 'Inter-SemiBold' },
    bold: { fontFamily: 'Inter-Bold' },
  },
  system: {
    regular: { fontWeight: '400' },
    medium: { fontWeight: '500' },
    semibold: { fontWeight: '600' },
    bold: { fontWeight: '700' },
  },
} as const satisfies { readonly [font: string]: { readonly [weight: string]: Face } };

export type Font = keyof typeof faces;

/** The code face. It is the phone's, so no font file is bundled for it. */
const codeFace = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** Each style at the app's default text size. Not exported: what is drawn has the size and font of `useTextStyles`. */
const design = {
  title: { weight: 'bold', fontSize: 28, lineHeight: 34 },
  heading: { weight: 'semibold', fontSize: 22, lineHeight: 28 },
  headline: { weight: 'semibold', fontSize: 17, lineHeight: 24 },
  body: { weight: 'regular', fontSize: 17, lineHeight: 24 },
  labelLarge: { weight: 'bold', fontSize: 19, lineHeight: 24 },
  label: { weight: 'semibold', fontSize: 17, lineHeight: 24 },
  subhead: { weight: 'medium', fontSize: 15, lineHeight: 20 },
  subheadStrong: { weight: 'bold', fontSize: 15, lineHeight: 20 },
  footnote: { weight: 'regular', fontSize: 13, lineHeight: 18 },
  footnoteStrong: { weight: 'bold', fontSize: 13, lineHeight: 18 },
  caption: { weight: 'medium', fontSize: 12, lineHeight: 16 },
  code: { weight: 'code', fontSize: 15, lineHeight: 20 },
} as const;

export type TextStyleName = keyof typeof design;

export const textStyleNames = Object.keys(design) as ReadonlyArray<TextStyleName>;

type TextStyles = {
  readonly [S in TextStyleName]: Face & { readonly fontSize: number; readonly lineHeight: number };
};

const stylesOf = (size: number, font: Font): TextStyles => {
  // The weight is named so that code inside bold words stays as light in the phone's font as in Inter.
  const face = { ...faces[font], code: { fontFamily: codeFace, fontWeight: '400' } } as const;
  return Object.fromEntries(
    Object.entries(design).map(([name, { weight, fontSize, lineHeight }]) => [
      name,
      {
        ...face[weight],
        fontSize: (fontSize * size) / defaultSize,
        lineHeight: (lineHeight * size) / defaultSize,
      },
    ]),
  ) as TextStyles;
};

/** The size the styles are designed at, in percent. */
const defaultSize = 100;

interface TextSetting {
  /** The app's own text size, in percent of the default. The phone's text size multiplies it. */
  readonly size: number;
  readonly font: Font;
  readonly styles: TextStyles;
  /** The same styles at the default size, for text in a box that does not grow. */
  readonly fixed: TextStyles;
}

const settingOf = (size: number, font: Font): TextSetting => ({
  size,
  font,
  styles: stylesOf(size, font),
  fixed: stylesOf(defaultSize, font),
});

const TextContext = createContext(settingOf(defaultSize, 'inter'));

/** Sets the size and the font of the text in it. One that is not given stays that of the text around. */
export const TextProvider = ({
  size: ownSize,
  font: ownFont,
  children,
}: {
  readonly size?: number;
  readonly font?: Font;
  readonly children: ReactNode;
}) => {
  const around = useContext(TextContext);
  const size = ownSize ?? around.size;
  const font = ownFont ?? around.font;
  const setting = useMemo(() => settingOf(size, font), [size, font]);
  return <TextContext.Provider value={setting}>{children}</TextContext.Provider>;
};

/** The named styles in the person's size and font, for what is not a `Text`. The phone's text size is not in them. */
export const useTextStyles = () => useContext(TextContext).styles;

/** How much larger than the design's the text is drawn: the app's text size times the phone's. */
export const useTextScale = () =>
  (useWindowDimensions().fontScale * useContext(TextContext).size) / defaultSize;

/** How tall a line of each style is drawn, for a box that holds one or stands beside it. */
export const useLineHeight = () => {
  const { fontScale } = useWindowDimensions();
  const styles = useTextStyles();
  return (variant: TextStyleName) => styles[variant].lineHeight * fontScale;
};

/** Text in one of the named styles. With `allowFontScaling` off it is in a box that does not grow, so it keeps its size. */
export const Text = ({
  variant = 'body',
  color = 'textPrimary',
  inherits = false,
  style,
  ...props
}: TextProps &
  (
    | {
        readonly variant?: TextStyleName;
        readonly color?: TextColor;
        readonly inherits?: false;
      }
    | {
        /** Words inside another text, which take its style and colour but for what `style` says. */
        readonly inherits: true;
        readonly variant?: never;
        readonly color?: never;
      }
  )) => {
  const { colors } = useTheme();
  const { styles, fixed } = useContext(TextContext);
  const named = props.allowFontScaling === false ? fixed : styles;
  return (
    <NativeText
      {...props}
      role={variant === 'title' || variant === 'heading' ? 'heading' : props.role}
      style={inherits ? style : [named[variant], { color: colors[color] }, style]}
    />
  );
};
