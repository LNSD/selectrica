import { type ComponentProps, type ReactNode, useCallback, useEffect, useRef } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../design/space';
import { useCoveredHeight, useSystemInsets } from './covered-height';

/**
 * A screen's content when all of it scrolls. It scrolls until its last control is clear of the system bar and the
 * keyboard, and of what floats there, and in landscape it keeps clear of the camera and the bar at the sides. The title
 * bar covers the top inset.
 */
export const ScreenScroll = ({
  gap = space[4],
  padding = space[4],
  above,
  below,
  ...scroll
}: {
  /** The space between the content's parts. */
  readonly gap?: number;
  /** The space around the content; 0 when its parts bring their own. */
  readonly padding?: number;
  /** Kept in place above what scrolls. It brings its own space. */
  readonly above?: ReactNode;
  /** Kept in place below what scrolls, over the keyboard and the system bar. It brings its own space. */
  readonly below?: ReactNode;
} & Pick<
  ComponentProps<typeof ScrollView>,
  | 'children'
  | 'innerViewRef'
  | 'keyboardShouldPersistTaps'
  | 'maintainVisibleContentPosition'
  | 'onLayout'
  | 'onMomentumScrollBegin'
  | 'onMomentumScrollEnd'
  | 'onScroll'
  | 'onScrollBeginDrag'
  | 'onScrollEndDrag'
  | 'ref'
  | 'refreshControl'
  | 'stickyHeaderIndices'
  | 'testID'
>) => {
  const { bottom, left, right } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  const system = useSystemInsets();
  const hasBelow = below !== undefined && below !== null;
  // The bottom inset also holds what the app floats there, which reaches higher than the system bar.
  const lift = hasBelow ? Math.max(covered, bottom) : covered > system.bottom ? covered : 0;
  const sides = { paddingLeft: left, paddingRight: right };
  return (
    // The keyboard shortens what scrolls, so Android brings the field being edited into view. The system bar does not:
    // the content passes beneath it, unless something is kept in place there.
    <View style={{ flex: 1, paddingBottom: lift }}>
      {above === undefined || above === null ? null : <View style={sides}>{above}</View>}
      <ScrollView
        {...scroll}
        contentContainerStyle={{
          gap,
          paddingTop: padding,
          paddingBottom: padding + Math.max(0, bottom - lift),
          paddingLeft: left + padding,
          paddingRight: right + padding,
        }}
      />
      {hasBelow ? <View style={sides}>{below}</View> : null}
    </View>
  );
};

/**
 * A screen's content when it can be long: `ScreenScroll` for rows of which only those near the screen are laid out,
 * under a `top` that always is. A row brings the space over it.
 */
export const ScreenList = <Row,>({
  top,
  rows,
  drawRow,
}: {
  readonly top: ReactNode;
  readonly rows: ReadonlyArray<Row>;
  /** Kept the same between renders while it draws the same, so the rows are not drawn again. */
  readonly drawRow: (row: Row) => ReactNode;
}) => {
  const { bottom, left, right } = useSafeAreaInsets();
  return (
    <FlatList
      data={rows}
      // The rows of one text never move, and another text replaces them all.
      keyExtractor={(_, index) => String(index)}
      renderItem={({ item }) => <>{drawRow(item)}</>}
      ListHeaderComponent={<View style={{ gap: space[4] }}>{top}</View>}
      initialNumToRender={12}
      windowSize={7}
      contentContainerStyle={{
        paddingTop: space[4],
        paddingBottom: space[4] + bottom,
        paddingLeft: left + space[4],
        paddingRight: right + space[4],
      }}
    />
  );
};

/** How long rows that come near the screen take to be laid out, in milliseconds. */
const layoutDelay = 100;

/**
 * A screen's content when it is read from its end, as a conversation is: `rows` from the last one to the first, under an
 * `above` that stays. It ends where its place does, which something under it bounds. It opens at the last row and stays
 * there as rows are added, unless the person has scrolled away from it; then what they read stays where it is. A row
 * brings the space over it.
 */
export const ScreenTail = <Row,>({
  above,
  rows,
  keyOf,
  drawRow,
  start,
  onStart,
  goTo,
}: {
  readonly above: ReactNode;
  readonly rows: ReadonlyArray<Row>;
  readonly keyOf: (row: Row) => string;
  /** Kept the same between renders while it draws the same, so the rows are not drawn again. */
  readonly drawRow: (row: Row) => ReactNode;
  /** Over the first row. */
  readonly start: ReactNode;
  /** The first row is near; undefined when there is nothing to do there. */
  readonly onStart: (() => void) | undefined;
  /** The row to bring into view, each time another object is given. One that is not among the rows moves nothing. */
  readonly goTo?: { readonly key: string } | undefined;
}) => {
  const { left, right } = useSafeAreaInsets();
  const list = useRef<FlatList<Row>>(null);
  const latest = useRef({ rows, keyOf });
  latest.current = { rows, keyOf };
  const showRow = useCallback((key: string) => {
    const { rows, keyOf } = latest.current;
    const index = rows.findIndex((row) => keyOf(row) === key);
    if (index !== -1) list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
  }, []);
  useEffect(() => {
    if (goTo !== undefined) showRow(goTo.key);
  }, [goTo, showRow]);
  // On what the list holds, which is drawn the right way round: Android swaps the sides of the list itself.
  const sides = { paddingLeft: left + space[4], paddingRight: right + space[4] };
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingLeft: left, paddingRight: right }}>{above}</View>
      <FlatList
        ref={list}
        inverted
        // A row far from the screen is not laid out yet: near where it must be, it soon is.
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
          if (goTo !== undefined) setTimeout(() => showRow(goTo.key), layoutDelay);
        }}
        style={{ flex: 1 }}
        data={rows}
        keyExtractor={keyOf}
        renderItem={({ item }) => <View style={sides}>{drawRow(item)}</View>}
        ListFooterComponent={<View style={[sides, { gap: space[3] }]}>{start}</View>}
        onEndReached={onStart}
        onEndReachedThreshold={0.5}
        maintainVisibleContentPosition={{
          minIndexForVisible: 0,
          autoscrollToTopThreshold: space[12],
        }}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        windowSize={9}
        // The list is drawn upside down, so its top is the bottom of the screen.
        contentContainerStyle={{ paddingVertical: space[4] }}
      />
    </View>
  );
};
