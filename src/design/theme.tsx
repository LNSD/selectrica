import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';
import { type Colors, colorsOf, type Mode } from './palette';

// The theme follows the phone: its light or dark appearance, its increased-contrast setting and reduced motion.
// The app offers no choice of its own (prd-005; adr-015 decision 1).

export interface Theme {
  readonly mode: Mode;
  readonly colors: Colors;
  /** iOS Reduce Motion, or Android's animations removed: motion becomes instant or a cross-fade (decision 12). */
  readonly reduceMotion: boolean;
}

type Listened = 'reduceMotionChanged' | 'highTextContrastChanged' | 'darkerSystemColorsChanged';

/** A boolean accessibility setting of the phone, read once and then followed. */
const useSetting = (read: (() => Promise<boolean>) | undefined, event: Listened | undefined) => {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (read === undefined || event === undefined) return;
    let live = true;
    read().then(
      (value) => live && setOn(value),
      () => {},
    );
    const subscription = AccessibilityInfo.addEventListener(event, setOn);
    return () => {
      live = false;
      subscription.remove();
    };
  }, [read, event]);
  return on;
};

const highContrast =
  Platform.OS === 'ios'
    ? {
        read: () => AccessibilityInfo.isDarkerSystemColorsEnabled(),
        event: 'darkerSystemColorsChanged' as const,
      }
    : Platform.OS === 'android'
      ? {
          read: () => AccessibilityInfo.isHighTextContrastEnabled(),
          event: 'highTextContrastChanged' as const,
        }
      : { read: undefined, event: undefined };

const readReduceMotion = () => AccessibilityInfo.isReduceMotionEnabled();

const modeOf = (dark: boolean, high: boolean): Mode =>
  dark ? (high ? 'DH' : 'D') : high ? 'LH' : 'L';

const ThemeContext = createContext<Theme>({
  mode: 'L',
  colors: colorsOf('L'),
  reduceMotion: false,
});

export const ThemeProvider = ({ children }: { readonly children: ReactNode }) => {
  const dark = useColorScheme() === 'dark';
  const high = useSetting(highContrast.read, highContrast.event);
  const reduceMotion = useSetting(readReduceMotion, 'reduceMotionChanged');
  const theme = useMemo(() => {
    const mode = modeOf(dark, high);
    return { mode, colors: colorsOf(mode), reduceMotion };
  }, [dark, high, reduceMotion]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
