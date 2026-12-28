import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const openKeyboardHeight = () => Keyboard.metrics()?.height ?? 0;

/**
 * How much of the screen's bottom the keyboard and the system bar cover. The app draws edge to edge, so Android does
 * not resize the window for the keyboard; whatever sits at the bottom lifts itself. Android's keyboard height leaves out the
 * system bar beneath it, iOS's includes it.
 */
export const useCoveredHeight = () => {
  const { bottom } = useSafeAreaInsets();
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
