import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { type Colors, colorsOf, type Mode } from './palette';

// The theme follows the phone's light or dark appearance. The app offers no choice of its own (adr-016 decision 1).

export interface Theme {
  readonly mode: Mode;
  readonly colors: Colors;
}

const ThemeContext = createContext<Theme>({
  mode: 'L',
  colors: colorsOf('L'),
});

export const ThemeProvider = ({ children }: { readonly children: ReactNode }) => {
  const dark = useColorScheme() === 'dark';
  const theme = useMemo(() => {
    const mode: Mode = dark ? 'D' : 'L';
    return { mode, colors: colorsOf(mode) };
  }, [dark]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
