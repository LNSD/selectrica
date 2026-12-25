import type { ComponentProps, ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../design/space';
import { useCoveredHeight } from './covered-height';

/**
 * A screen's content when all of it scrolls. It scrolls until its last control is clear of the system bar and the
 * keyboard, and in landscape it keeps clear of the camera and the bar at the sides. The title bar covers the top inset.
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
  const lifted = covered > bottom || (below !== undefined && below !== null);
  const sides = { paddingLeft: left, paddingRight: right };
  return (
    // The keyboard shortens what scrolls, so Android brings the field being edited into view. The system bar does not:
    // the content passes beneath it, unless something is kept in place there.
    <View style={{ flex: 1, paddingBottom: lifted ? covered : 0 }}>
      {above === undefined || above === null ? null : <View style={sides}>{above}</View>}
      <ScrollView
        {...scroll}
        contentContainerStyle={{
          gap,
          paddingTop: padding,
          paddingBottom: padding + (lifted ? 0 : bottom),
          paddingLeft: left + padding,
          paddingRight: right + padding,
        }}
      />
      {below === undefined || below === null ? null : <View style={sides}>{below}</View>}
    </View>
  );
};
