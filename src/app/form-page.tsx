import { type ComponentRef, type ReactNode, useCallback, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { KeepInViewContext } from '../design/keep-in-view';
import { space } from '../design/space';
import { useCoveredHeight } from './covered-height';

/**
 * A scrolling page of fields that ends above the keyboard, so the field in use can always be scrolled into view. The
 * phone scrolls to the field; the page scrolls on to the part the field asks to keep in view, such as its error.
 */
export const FormPage = ({ children }: { readonly children: ReactNode }) => {
  const covered = useCoveredHeight();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ComponentRef<typeof View>>(null);
  const kept = useRef<ComponentRef<typeof View>>(null);
  const top = useRef(0);
  const height = useRef(0);

  const reveal = useCallback(() => {
    if (kept.current === null || content.current === null) return;
    kept.current.measureLayout(content.current, (_left, partTop, _width, partHeight) => {
      const under = partTop + partHeight + space[2] - (top.current + height.current);
      if (under > 0) scroll.current?.scrollTo({ y: top.current + under });
    });
  }, []);

  const keepInView = useCallback(
    (part: ComponentRef<typeof View> | null) => {
      kept.current = part;
      reveal();
    },
    [reveal],
  );

  return (
    <View style={[styles.page, { paddingBottom: covered }]}>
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
          <KeepInViewContext.Provider value={keepInView}>{children}</KeepInViewContext.Provider>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: space[4], gap: space[4] },
});
