import { RefreshControl } from 'react-native';
import { useTheme } from '../design/theme';

/** What a list or page is pulled down with to load it again, drawn in text secondary (adr-016 decision 6). */
export const usePullControl = ({
  refreshing,
  onRefresh,
}: {
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
}) => {
  const { colors } = useTheme();
  // The scroll container lays its content out inside this very element, so it is given one, not a component around it.
  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      colors={[colors.textSecondary]}
      tintColor={colors.textSecondary}
      progressBackgroundColor={colors.raised}
    />
  );
};
