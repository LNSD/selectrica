import type { ComponentProps, ReactNode } from 'react';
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
