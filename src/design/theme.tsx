import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { type Colors, colorsOf, type Mode, type ThemeName } from './palette';

// The app is light or dark as the person prefers, or as the phone is, in the theme they chose for that side (adr-016
// decision 1). It is given those choices as plain values: where they are kept is the app's to know (adr-016 decision 17).

/** Light or dark whatever the phone is set to, or what the phone does, as it does it. */
export type ModePreference = 'system' | 'light' | 'dark';

/** The theme used in light and the one used in dark, each chosen on its own. */
export interface ThemePair {
  readonly light: ThemeName;
  readonly dark: ThemeName;
}

export interface Theme {
  readonly mode: Mode;
  readonly colors: Colors;
}

const ThemeContext = createContext<Theme>({
  mode: 'L',
  colors: colorsOf('selectric', 'L'),
});

export const ThemeProvider = ({
  preference,
  themes,
  children,
}: {
  readonly preference: ModePreference;
  readonly themes: ThemePair;
  readonly children: ReactNode;
}) => {
  const phone = useColorScheme();
  const dark = (preference === 'system' ? phone : preference) === 'dark';
  const name = dark ? themes.dark : themes.light;
  const theme = useMemo(() => {
    const mode: Mode = dark ? 'D' : 'L';
    return { mode, colors: colorsOf(name, mode) };
  }, [dark, name]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
