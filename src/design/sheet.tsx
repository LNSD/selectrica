import { type ReactNode, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  ScrollView,
  StyleSheet,
  useAnimatedValue,
  View,
  type ViewProps,
} from 'react-native';
import { CloseButton } from './icon-button';
import { useFloating } from './places-bar';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** A sheet from edge to edge over the screen it was opened on, as tall as its place, with its title beside Close. */
export const Sheet = ({
  title,
  edges,
  onClose,
  children,
}: {
  readonly title: string;
  /** The room kept beside what it holds, clear of the phone's own bars and camera. */
  readonly edges: { readonly left: number; readonly right: number };
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => (
  <View style={[styles.sheet, useFloating()]}>
    <View
      style={[
        styles.head,
        { paddingLeft: edges.left + space[1], paddingRight: edges.right + space[1] },
      ]}
    >
      <CloseButton onPress={onClose} />
      <Text variant="headline" role="heading" style={styles.title}>
        {title}
      </Text>
      {/* As wide as Close, so the title stands in the middle. */}
      <View style={styles.balance} />
    </View>
    {children}
  </View>
);

/** How far down the sheet is dragged before it closes as the finger lifts. */
const sheetCloseDistance = 80;

/** Follows a finger down from the handle, and closes the sheet or puts it back as the finger lifts. */
export const useSheetDrag = (onClose: () => void) => {
  const dragged = useAnimatedValue(0);
  const latest = useRef(onClose);
  latest.current = onClose;
  const [pan] = useState(() => {
    const settleBack = () =>
      Animated.timing(dragged, { toValue: 0, duration: 200, useNativeDriver: false }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > space[1] && dy > Math.abs(dx),
      onPanResponderMove: (_, { dy }) => dragged.setValue(Math.max(0, dy)),
      onPanResponderRelease: (_, { dy }) => {
        if (dy > sheetCloseDistance) latest.current();
        else settleBack();
      },
      onPanResponderTerminate: settleBack,
    });
  });
  return { dragged, handlers: pan.panHandlers };
};

/** What a finger drags a sheet down by. */
export const SheetHandle = ({ style, ...view }: Omit<ViewProps, 'children'>) => (
  <View {...view} style={[styles.handleArea, style]}>
    <View style={[styles.handle, { backgroundColor: useTheme().colors.controlOutline }]} />
  </View>
);

/**
 * A sheet as tall as what it holds, at the bottom of the screen it was opened on: a name with what it is of under it, and
 * then what can be done. A drag of its handle closes it, as whatever stands behind it does. It grows no taller than its
 * place: what it holds that shrinks does so first, and then the name, which scrolls.
 */
export const LowSheet = ({
  title,
  about,
  edges,
  onClose,
  children,
}: {
  readonly title: string;
  readonly about?: string | undefined;
  /** The room kept beneath and beside what it holds. */
  readonly edges: { readonly bottom: number; readonly left: number; readonly right: number };
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => {
  const { dragged, handlers } = useSheetDrag(onClose);
  return (
    <Animated.View
      style={[
        styles.low,
        useFloating(),
        {
          paddingBottom: edges.bottom + space[4],
          paddingLeft: edges.left + space[4],
          paddingRight: edges.right + space[4],
          transform: [{ translateY: dragged }],
        },
      ]}
    >
      <SheetHandle {...handlers} style={styles.overTitle} />
      <ScrollView style={styles.name}>
        <Text variant="headline" role="heading">
          {title}
        </Text>
        {about === undefined ? null : (
          <Text variant="subhead" color="textSecondary">
            {about}
          </Text>
        )}
      </ScrollView>
      {children}
    </Animated.View>
  );
};

/** For the part of a `LowSheet` that gives way before its name, down to a height of its own. */
export const shrinksFirst = { flexShrink: 1000 };

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    borderTopLeftRadius: radius.menu,
    borderTopRightRadius: radius.menu,
    overflow: 'hidden',
  },
  low: {
    flexShrink: 1,
    borderTopLeftRadius: radius.menu,
    borderTopRightRadius: radius.menu,
    gap: space[3],
  },
  // It gives way only once what shrinks as `shrinksFirst` can no more.
  name: { flexGrow: 0, flexShrink: 1 },
  // As tall as a finger needs to take hold of it.
  handleArea: { height: minimumTarget, alignItems: 'center', justifyContent: 'center' },
  // With the title close under the handle.
  overTitle: { justifyContent: 'flex-start', paddingTop: space[3], marginBottom: -space[6] },
  handle: { width: space[8], height: space[1], borderRadius: 2 },
  head: { flexDirection: 'row', alignItems: 'center', paddingTop: space[1] },
  title: { flex: 1, textAlign: 'center' },
  balance: { width: minimumTarget },
});
