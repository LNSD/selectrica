import * as SplashScreen from 'expo-splash-screen';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

// Before anything renders, or the launch screen hides at the first render whatever that shows.
void SplashScreen.preventAutoHideAsync();

/** Counts one part of the app that has nothing to show yet, and returns how to stop counting it. */
type Wait = () => () => void;

const WaitContext = createContext<Wait>(() => () => {});
const CoveredContext = createContext(false);

/** Whether the launch screen still covers the app. */
export const useCovered = () => useContext(CoveredContext);

/**
 * Keeps the launch screen up while a `NothingYet` is drawn below it, and hides it, once and for good, at the first
 * frame with none. Whatever else is drawn hides it, a failure included, so no screen has to say that it is ready.
 */
export const LaunchScreen = ({ children }: { readonly children: ReactNode }) => {
  const [covered, setCovered] = useState(true);
  const waiting = useRef(0);
  const hidden = useRef(false);

  // On the next frame: a screen that takes another's place starts its own wait in the commit that ends the other's.
  const hideWhenDrawn = useCallback(() => {
    requestAnimationFrame(() => {
      if (hidden.current || waiting.current > 0) return;
      hidden.current = true;
      SplashScreen.hide();
      setCovered(false);
    });
  }, []);
  const wait = useCallback<Wait>(() => {
    waiting.current += 1;
    return () => {
      waiting.current -= 1;
      hideWhenDrawn();
    };
  }, [hideWhenDrawn]);
  useLayoutEffect(hideWhenDrawn, [hideWhenDrawn]);

  return (
    <WaitContext value={wait}>
      <CoveredContext value={covered}>{children}</CoveredContext>
    </WaitContext>
  );
};

/**
 * Drawn in place of content still being read from the phone, or of a screen about to hand over to another. During a
 * start the launch screen stays up over it, so only for a wait that is certain to end: never for the server, since a
 * start works offline, nor for a state that can last, such as no server chosen. Those draw null, or say what is wrong.
 */
export const NothingYet = () => {
  const wait = useContext(WaitContext);
  useLayoutEffect(wait, [wait]);
  return null;
};
