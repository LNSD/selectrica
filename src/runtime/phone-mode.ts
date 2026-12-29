import { requireNativeModule } from 'expo';
import { useSyncExternalStore } from 'react';
import { Appearance, Platform } from 'react-native';

type PhoneMode = 'light' | 'dark';

// `modules/phone-mode`, which exists on Android alone.
const android =
  Platform.OS === 'android'
    ? requireNativeModule<{ readonly current: () => PhoneMode }>('PhoneMode')
    : undefined;

const current = (): PhoneMode =>
  android?.current() ?? (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light');

const subscribe = (onChange: () => void) => {
  const listening = Appearance.addChangeListener(onChange);
  return () => listening.remove();
};

/**
 * The mode the phone itself is in, live while the app follows it. React Native's `useColorScheme` gives the mode the app
 * is drawn in: after a choice of light or dark is given up, that is the old choice until Android has let go of it.
 */
export const usePhoneMode = () => useSyncExternalStore(subscribe, current);
