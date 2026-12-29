import { useAtomMount, useAtomValue } from '@effect/atom-react';
import { type ReactNode, useEffect } from 'react';
import { Appearance } from 'react-native';
import { TextProvider } from '../../design/text';
import { ThemeProvider } from '../../design/theme';
import { usePhoneMode } from '../../runtime/phone-mode';
import { appRuntime } from '../../runtime/runtime';
import { NothingYet } from '../launch-screen';
import { appearanceNow, themesOf } from './state';

/**
 * The design system's theme and text in the appearance the person chose. It draws nothing until the phone's record is
 * read, so the first frame is right. That read always ends.
 */
export const AppearanceProvider = ({ children }: { readonly children: ReactNode }) => {
  // The app's services start beside that read, not after it.
  useAtomMount(appRuntime);
  const appearance = useAtomValue(appearanceNow);
  const phone = usePhoneMode();
  const mode = appearance?.mode;
  // Android is told too: the selection handles and text menu it draws would stay in the phone's mode.
  useEffect(() => {
    if (mode !== undefined) Appearance.setColorScheme(mode === 'system' ? 'auto' : mode);
  }, [mode]);
  if (appearance === undefined) return <NothingYet />;
  // Android goes back to the phone's mode a moment after it is told, so System takes that mode from the phone itself.
  return (
    <ThemeProvider
      preference={appearance.mode === 'system' ? phone : appearance.mode}
      themes={themesOf(appearance)}
    >
      <TextProvider size={appearance.textSize} font={appearance.font}>
        {children}
      </TextProvider>
    </ThemeProvider>
  );
};
