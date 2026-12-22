import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused } from '@react-navigation/native';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '../design/space';
import { ToastHost } from '../design/toast';
import { useCoveredHeight } from './covered-height';

// Where the app's toasts sit (adr-016 decision 19). The host is above the navigator, so a toast outlives its screen,
// and each screen reports what only it can measure: its title bar and the button it pins to the bottom.

/** What one screen holds at its edges: how far down its title bar reaches, and how high its pinned button does. */
interface ScreenEdges {
  readonly titleBar: number;
  readonly pinned: number;
}

const ReportEdgesContext = createContext<(edges: ScreenEdges) => void>(() => {});
const ReportPinnedContext = createContext<(height: number) => void>(() => {});

/** The app's one toast host, between the title bar and whatever holds the bottom edge. */
export const Toasts = ({ children }: { readonly children: ReactNode }) => {
  const [{ titleBar, pinned }, setEdges] = useState<ScreenEdges>({ titleBar: 0, pinned: 0 });
  const covered = useCoveredHeight();
  return (
    <ReportEdgesContext.Provider value={setEdges}>
      <ToastHost topEdge={titleBar} bottomEdge={covered + pinned}>
        {children}
      </ToastHost>
    </ReportEdgesContext.Provider>
  );
};

/** Wraps every screen of the stack, and tells the host the edges of the one in front. */
export const ScreenEdgesReport = ({ children }: { readonly children: ReactNode }) => {
  const report = useContext(ReportEdgesContext);
  const titleBar = useHeaderHeight();
  const [pinned, setPinned] = useState(0);
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) report({ titleBar, pinned });
  }, [focused, titleBar, pinned, report]);
  return <ReportPinnedContext.Provider value={setPinned}>{children}</ReportPinnedContext.Provider>;
};

/**
 * The button a screen pins to its bottom, below what scrolls. A bottom toast stays above it. The screen itself lifts
 * it over the keyboard and the system bar, with `useCoveredHeight`.
 */
export const PinnedButton = ({ children }: { readonly children: ReactNode }) => {
  const report = useContext(ReportPinnedContext);
  useEffect(() => () => report(0), [report]);
  return (
    <View style={styles.around}>
      {/* Measured from the button's top edge, not from the gap above it, so a toast sits close to the button. */}
      <View style={styles.pinned} onLayout={({ nativeEvent }) => report(nativeEvent.layout.height)}>
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  around: { paddingTop: space[4], paddingHorizontal: space[4] },
  pinned: { paddingBottom: space[4] },
});
