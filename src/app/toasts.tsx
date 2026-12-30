import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused } from '@react-navigation/native';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../design/space';
import { ToastHost } from '../design/toast';
import { useAnnounceBar } from './connection/announce';
import { useCoveredHeight } from './covered-height';

// Where the app's toasts sit (adr-016 decision 19). The host is above the navigator, so a toast outlives its screen,
// and each screen reports what only it can measure: its title bar, the button it pins to the bottom and what floats
// there: the bar of the places, the connection notice. The notice is announced from here too: every screen draws its own,
// and only what is above the navigator knows that the next screen's says what was already spoken.

/** What floats at the bottom of one screen: how high it reaches, 0 with nothing there, and what the connection notice says. */
interface Bar {
  readonly height: number;
  readonly words: string | undefined;
  /** Whether it tells a problem, which a timed toast gives way to. */
  readonly urgent: boolean;
  readonly busy: boolean;
}

/** What one screen holds at its edges: how far down its title bar reaches, and how high its button and bar do. */
interface ScreenEdges {
  readonly titleBar: number;
  readonly pinned: number;
  /** Undefined on a screen that never has the notice. */
  readonly bar?: Bar | undefined;
}

const ReportEdgesContext = createContext<(edges: ScreenEdges) => void>(() => {});
const ReportPinnedContext = createContext<(height: number) => void>(() => {});
const TitleBarContext = createContext(0);
const ReportBarContext = createContext<(bar: Bar | undefined) => void>(() => {});

/** Tells the toasts, and whoever listens to the phone speak, what floats at the bottom of this screen. */
export const useReportBar = () => useContext(ReportBarContext);

/** Where the title bar of the screen in front ends, for what the navigator draws over every screen. */
export const useTitleBarEnd = () => useContext(TitleBarContext);

/** The app's one toast host, between the title bar and whatever holds the bottom edge. */
export const Toasts = ({ children }: { readonly children: ReactNode }) => {
  const [{ titleBar, pinned, bar }, setEdges] = useState<ScreenEdges>({ titleBar: 0, pinned: 0 });
  const covered = useCoveredHeight();
  useAnnounceBar(bar);
  return (
    <ReportEdgesContext.Provider value={setEdges}>
      <ToastHost
        topEdge={titleBar}
        // What floats there is measured from the screen's bottom edge, the keyboard and the system bar included.
        bottomEdge={Math.max(covered, bar?.height ?? 0) + pinned}
        outranked={bar?.urgent}
      >
        <TitleBarContext.Provider value={titleBar}>{children}</TitleBarContext.Provider>
      </ToastHost>
    </ReportEdgesContext.Provider>
  );
};

/** Wraps every screen of the stack, and tells the host the edges of the one in front. */
export const ScreenEdgesReport = ({ children }: { readonly children: ReactNode }) => {
  const report = useContext(ReportEdgesContext);
  const { top } = useSafeAreaInsets();
  // A screen without a title bar still has the status bar at its top.
  const titleBar = Math.max(useHeaderHeight(), top);
  const [pinned, setPinned] = useState(0);
  const [bar, setBar] = useState<Bar>();
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) report({ titleBar, pinned, bar });
  }, [focused, titleBar, pinned, bar, report]);
  return (
    <ReportPinnedContext.Provider value={setPinned}>
      <ReportBarContext.Provider value={setBar}>{children}</ReportBarContext.Provider>
    </ReportPinnedContext.Provider>
  );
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
