import { type ComponentRef, type ReactNode, useCallback, useRef } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { KeepInViewContext } from '../design/keep-in-view';
import { space } from '../design/space';
import { StepLine } from '../design/step-line';
import { useCoveredHeight } from './covered-height';
import { PinnedButton } from './toasts';

/**
 * The least height above the keyboard that holds the title bar, the steps, a field and the button together. A phone on
 * its side with the keyboard open has less.
 */
const heightToPin = 300;

/**
 * A scrolling page of fields that ends above the keyboard, so the field in use can always be scrolled into view. The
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
  const covered = useCoveredHeight();
  const window = useWindowDimensions();
  // Without the room, the steps and the button scroll with the page, or they would hide the field being typed in.
  const pinned = window.height - covered >= heightToPin;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ComponentRef<typeof View>>(null);
  const kept = useRef<ComponentRef<typeof View>>(null);
  const top = useRef(0);
  const height = useRef(0);

  const reveal = useCallback(() => {
    if (kept.current === null || content.current === null) return;
    kept.current.measureLayout(content.current, (_left, partTop, _width, partHeight) => {
      const end = partTop + partHeight + space[2];
      if (partTop >= top.current && end <= top.current + height.current) return;
      // At the bottom of what shows, so the field the part belongs to shows above it.
      scroll.current?.scrollTo({ y: Math.max(0, end - height.current) });
    });
  }, []);

  const keepInView = useCallback(
    (part: ComponentRef<typeof View> | null) => {
      kept.current = part;
      reveal();
    },
    [reveal],
  );

  const stepLine =
    steps === undefined ? null : <StepLine steps={steps.names} active={steps.active} />;

  return (
    <View style={[styles.page, { paddingBottom: covered }]}>
      {pinned && stepLine !== null ? <View style={styles.steps}>{stepLine}</View> : null}
      <ScrollView
        ref={scroll}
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
        <View ref={content} style={styles.content}>
          {pinned ? null : stepLine}
          <KeepInViewContext.Provider value={keepInView}>{children}</KeepInViewContext.Provider>
          {pinned ? null : action}
        </View>
      </ScrollView>
      {action === undefined || !pinned ? null : <PinnedButton>{action}</PinnedButton>}
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1 },
  steps: { paddingHorizontal: space[4], paddingTop: space[2] },
  content: { padding: space[4], gap: space[4] },
});
