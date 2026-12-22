import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused } from '@react-navigation/native';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { ToastHost } from '../design/toast';
import { useCoveredHeight } from './covered-height';

// Where the app's toasts sit (adr-016 decision 19). The host is above the navigator, so a toast outlives its screen,
// and each screen reports the title bar only it can measure.

const TitleBarContext = createContext<(height: number) => void>(() => {});

/** The app's one toast host, between the title bar and whatever holds the bottom edge. */
export const Toasts = ({ children }: { readonly children: ReactNode }) => {
  const [titleBar, setTitleBar] = useState(0);
  const covered = useCoveredHeight();
  return (
    <TitleBarContext.Provider value={setTitleBar}>
      <ToastHost topEdge={titleBar} bottomEdge={covered}>
        {children}
      </ToastHost>
    </TitleBarContext.Provider>
  );
};

/** Wraps every screen of the stack, and tells the host how far down the title bar of the one in front reaches. */
export const TitleBarReport = ({ children }: { readonly children: ReactNode }) => {
  const report = useContext(TitleBarContext);
  const height = useHeaderHeight();
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) report(height);
  }, [focused, height, report]);
  return children;
};
