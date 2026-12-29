import { useAtomMount, useAtomValue } from '@effect/atom-react';
import { type ReactNode, useEffect } from 'react';
import { Appearance } from 'react-native';
import { ThemeProvider } from '../../design/theme';
import { appRuntime } from '../../runtime/runtime';
import { NothingYet } from '../launch-screen';
import { appearanceNow, themesOf } from './state';

/**
 * The design system's theme in the appearance the person chose. It draws nothing until the phone's record is read, so
 * the first frame is in the right mode and theme. That read always ends.
 */
export const AppearanceProvider = ({ children }: { readonly children: ReactNode }) => {
  // The app's services start beside that read, not after it.
  useAtomMount(appRuntime);
  const appearance = useAtomValue(appearanceNow);
  const mode = appearance?.mode;
  // Android is told too: the selection handles and text menu it draws would stay in the phone's mode.
  useEffect(() => {
    if (mode !== undefined) Appearance.setColorScheme(mode === 'system' ? 'auto' : mode);
  }, [mode]);
  if (appearance === undefined) return <NothingYet />;
  return (
    <ThemeProvider preference={appearance.mode} themes={themesOf(appearance)}>
      {children}
    </ThemeProvider>
  );
};
