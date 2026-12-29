import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { type Colors, colorsOf, type Mode } from './palette';

// The theme is light or dark as the person prefers, or as the phone is (adr-016 decision 1). It is given that preference as
// a plain value: where it is kept is the app's to know (adr-016 decision 17).

/** Light or dark whatever the phone is set to, or what the phone does, as it does it. */
export type ModePreference = 'system' | 'light' | 'dark';

export interface Theme {
  readonly mode: Mode;
  readonly colors: Colors;
}

const ThemeContext = createContext<Theme>({
  mode: 'L',
  colors: colorsOf('L'),
});

export const ThemeProvider = ({
  preference,
  children,
}: {
  readonly preference: ModePreference;
  readonly children: ReactNode;
}) => {
  const phone = useColorScheme();
  const dark = (preference === 'system' ? phone : preference) === 'dark';
  const theme = useMemo(() => {
    const mode: Mode = dark ? 'D' : 'L';
    return { mode, colors: colorsOf(mode) };
  }, [dark]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
