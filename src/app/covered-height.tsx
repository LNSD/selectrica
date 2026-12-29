import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { type EdgeInsets, useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../design/space';

const SystemInsetsContext = createContext<EdgeInsets | undefined>(undefined);

/** Keeps the phone's own insets, above where a screen's bottom inset also holds what floats there. */
export const KeepSystemInsets = ({ children }: { readonly children: ReactNode }) => (
  <SystemInsetsContext value={useSafeAreaInsets()}>{children}</SystemInsetsContext>
);

/** How far the system's bars reach in, whatever the app itself draws over the bottom of the screen. */
export const useSystemInsets = () => {
  const here = useSafeAreaInsets();
  return useContext(SystemInsetsContext) ?? here;
};

const openKeyboardHeight = () => Keyboard.metrics()?.height ?? 0;

/**
 * How much of the screen's bottom the keyboard and the system bar cover. The app draws edge to edge, so Android does
 * not resize the window for the keyboard; whatever sits at the bottom lifts itself. Android's keyboard height leaves out the
 * system bar beneath it, iOS's includes it.
 */
export const useCoveredHeight = () => {
  const { bottom } = useSystemInsets();
  // Android tells only of a keyboard that opens or changes height, so a page opened over an open one asks for it.
  const [keyboard, setKeyboard] = useState(openKeyboardHeight);
  useEffect(() => {
    // It can have moved since the first render, before anything listened.
    setKeyboard(openKeyboardHeight());
    const shown = Keyboard.addListener('keyboardDidShow', (event) =>
      setKeyboard(event.endCoordinates.height),
    );
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return Platform.OS === 'android' ? keyboard + bottom : Math.max(keyboard, bottom);
};

/** Where what floats at the bottom of a screen has its lower edge: over the keyboard while it is up, else the system bar. */
export const useFloatingEdge = () => {
  const { bottom } = useSystemInsets();
  const covered = useCoveredHeight();
  const keyboardUp = covered > bottom;
  return { keyboardUp, edge: Math.max(covered + space[2], space[4]) };
};
