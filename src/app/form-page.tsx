import { useHeaderHeight } from '@react-navigation/elements';
import { useNavigation } from '@react-navigation/native';
import {
  type ComponentRef,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { type ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeepInViewContext, KeepWholeContext, type WholePart } from '../design/keep-in-view';
import { space } from '../design/space';
import { StepLine } from '../design/step-line';
import { useCoveredHeight } from './covered-height';
import { ScreenScroll } from './screen-scroll';
import { PinnedButton } from './toasts';

/**
 * The least height above the keyboard that holds the title bar, the steps, a field and the button together. A phone on
 * its side with the keyboard open has less.
 */
const heightToPin = 300;

/**
 * Takes the title bar away while the keyboard leaves less room under it than `whole` and the space below it need. The room is
 * always the one the bar would leave if it were shown: judged by the room there is without it, the bar would come back
 * and go again. A space above `whole` is not asked for: a phone about 412 tall on its side has room for all but that, and
 * keeps its title bar.
 */
const useTitleBarGivesWay = (whole: WholePart | null, covered: number) => {
  const navigation = useNavigation();
  const { bottom } = useSafeAreaInsets();
  const window = useWindowDimensions();
  // The navigator reports no height for a bar that is away, so the last one it had is kept.
  const reported = useHeaderHeight();
  const [titleBar, setTitleBar] = useState(reported);
  if (reported > 0 && reported !== titleBar) setTitleBar(reported);

  const room = window.height - covered - titleBar;
  const away = whole !== null && covered > bottom && room < whole.height + space[2];
  useLayoutEffect(() => {
    if (!away) return;
    navigation.setOptions({ headerShown: false });
    return () => navigation.setOptions({ headerShown: true });
  }, [away, navigation]);
  return away;
};

/**
 * A `ScreenScroll` of fields. It ends above the keyboard, so the field in use can always be scrolled into view. The
 * phone scrolls to the field; the page scrolls on to the part the field asks to keep in view, such as its error.
 * Where the screen is too short for a part that has to show whole, the title bar gives way to it.
 */
export const FormPage = ({
  steps,
  action,
  children,
}: {
  /** The page's place in a flow, on the line under the title bar. */
  readonly steps?: { readonly names: ReadonlyArray<string>; readonly active: number };
  /** The page's button, kept above the keyboard whatever is scrolled, where the height allows. */
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) => {
  const { top: topInset, bottom } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  const window = useWindowDimensions();
  const [whole, setWhole] = useState<WholePart | null>(null);
  const titleBarAway = useTitleBarGivesWay(whole, covered);
  // Without the room, the steps and the button scroll with the page, or they would hide the field being typed in.
  const pinned = window.height - covered >= heightToPin;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ComponentRef<typeof View>>(null);
  const kept = useRef<ReadonlyArray<ComponentRef<typeof View>>>([]);
  // The part the title bar gave way to; none while the bar shows.
  const wholeWhileBarAway = useRef<ComponentRef<typeof View> | null>(null);
  // Whether the person's finger moves the page, or its throw does.
  const byHand = useRef(false);
  const top = useRef(0);
  const height = useRef(0);
  const pinnedAction = pinned && action !== undefined ? action : undefined;
  // With the keyboard closed and no button in place the page passes beneath the system bar, so what is there is not in
  // view. When that is so must match `lifted` in `ScreenScroll`.
  const beneathBar = useRef(0);
  useLayoutEffect(() => {
    beneathBar.current = covered > bottom || pinnedAction !== undefined ? 0 : bottom;
    wholeWhileBarAway.current = titleBarAway && whole !== null ? whole.view : null;
  });

  const reveal = useCallback(() => {
    const page = content.current;
    if (page === null) return;
    const madeRoomFor = wholeWhileBarAway.current;
    const barAway = madeRoomFor !== null;
    const show = ([part, ...smaller]: ReadonlyArray<ComponentRef<typeof View>>) =>
      part?.measureLayout(page, (_left, partTop, _width, partHeight) => {
        const end = partTop + partHeight + space[2];
        const seen = height.current - beneathBar.current;
        if (end - partTop > seen && smaller.length > 0) return show(smaller);
        // With the title bar away nothing but the status bar is above, so the part keeps a space from it too.
        const start = barAway ? partTop - space[2] : partTop;
        if (start >= top.current && end <= top.current + seen) return;
        // At the bottom of what shows, so the field the part belongs to shows above it.
        // While the title bar is away the page jumps: `onScroll` would take each step of a glide for the phone moving
        // the page.
        scroll.current?.scrollTo({ y: Math.max(0, end - seen), animated: !barAway });
      });
    show(kept.current.length === 0 && barAway ? [madeRoomFor] : kept.current);
  }, []);

  const keepInView = useCallback(
    (part: ComponentRef<typeof View> | null, least: ComponentRef<typeof View> | null = null) => {
      kept.current = [part, least].filter((view) => view !== null);
      reveal();
    },
    [reveal],
  );

  const stepLine =
    steps === undefined ? null : <StepLine steps={steps.names} active={steps.active} />;

  return (
    <ScreenScroll
      ref={scroll}
      innerViewRef={content}
      above={
        titleBarAway ? (
          // The title bar no longer keeps the page clear of the status bar.
          <View style={{ height: topInset }} />
        ) : pinned && stepLine !== null ? (
          <View style={styles.steps}>{stepLine}</View>
        ) : null
      }
      below={pinnedAction === undefined ? null : <PinnedButton>{pinnedAction}</PinnedButton>}
      keyboardShouldPersistTaps="handled"
      onScroll={({ nativeEvent }) => {
        top.current = nativeEvent.contentOffset.y;
        // Android scrolls just far enough to show the caret, as when the keyboard returns with the app, and that can
        // come last. The person can still scroll away.
        if (wholeWhileBarAway.current !== null && !byHand.current) reveal();
      }}
      onScrollBeginDrag={() => {
        byHand.current = true;
      }}
      onScrollEndDrag={() => {
        byHand.current = false;
      }}
      onMomentumScrollBegin={() => {
        byHand.current = true;
      }}
      onMomentumScrollEnd={() => {
        byHand.current = false;
      }}
      // The keyboard opening again, as on return from another app, takes the height the part was in.
      onLayout={({ nativeEvent }) => {
        height.current = nativeEvent.layout.height;
        reveal();
      }}
    >
      {pinned ? null : stepLine}
      <KeepInViewContext.Provider value={keepInView}>
        <KeepWholeContext.Provider value={setWhole}>{children}</KeepWholeContext.Provider>
      </KeepInViewContext.Provider>
      {pinned ? null : action}
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  steps: { paddingHorizontal: space[4], paddingTop: space[2] },
});
