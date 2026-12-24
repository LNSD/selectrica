import { type ComponentRef, type ReactNode, useCallback, useLayoutEffect, useRef } from 'react';
import { type ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeepInViewContext } from '../design/keep-in-view';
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
 * A `ScreenScroll` of fields. It ends above the keyboard, so the field in use can always be scrolled into view. The
 * phone scrolls to the field; the page scrolls on to the part the field asks to keep in view, such as its error.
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
  const { bottom } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  const window = useWindowDimensions();
  // Without the room, the steps and the button scroll with the page, or they would hide the field being typed in.
  const pinned = window.height - covered >= heightToPin;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ComponentRef<typeof View>>(null);
  const kept = useRef<ReadonlyArray<ComponentRef<typeof View>>>([]);
  const top = useRef(0);
  const height = useRef(0);
  const pinnedAction = pinned && action !== undefined ? action : undefined;
  // With the keyboard closed and no button in place the page passes beneath the system bar, so what is there is not in
  // view. When that is so must match `lifted` in `ScreenScroll`.
  const beneathBar = useRef(0);
  useLayoutEffect(() => {
    beneathBar.current = covered > bottom || pinnedAction !== undefined ? 0 : bottom;
  });

  const reveal = useCallback(() => {
    const page = content.current;
    if (page === null) return;
    const show = ([part, ...smaller]: ReadonlyArray<ComponentRef<typeof View>>) =>
      part?.measureLayout(page, (_left, partTop, _width, partHeight) => {
        const end = partTop + partHeight + space[2];
        const seen = height.current - beneathBar.current;
        if (end - partTop > seen && smaller.length > 0) return show(smaller);
        if (partTop >= top.current && end <= top.current + seen) return;
        // At the bottom of what shows, so the field the part belongs to shows above it.
        scroll.current?.scrollTo({ y: Math.max(0, end - seen) });
      });
    show(kept.current);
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
      above={pinned && stepLine !== null ? <View style={styles.steps}>{stepLine}</View> : null}
      below={pinnedAction === undefined ? null : <PinnedButton>{pinnedAction}</PinnedButton>}
      keyboardShouldPersistTaps="handled"
      onScroll={({ nativeEvent }) => {
        top.current = nativeEvent.contentOffset.y;
      }}
      // The keyboard opening again, as on return from another app, takes the height the part was in.
      onLayout={({ nativeEvent }) => {
        height.current = nativeEvent.layout.height;
        reveal();
      }}
    >
      {pinned ? null : stepLine}
      <KeepInViewContext.Provider value={keepInView}>{children}</KeepInViewContext.Provider>
      {pinned ? null : action}
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  steps: { paddingHorizontal: space[4], paddingTop: space[2] },
});
