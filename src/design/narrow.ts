import { useWindowDimensions } from 'react-native';

/** The width of the narrowest phone the app is drawn for. */
const narrowest = 320;

/**
 * Whether words have as little room as on the narrowest phone at the default text size: on that phone, or on a wider one
 * whose text is larger by as much. What sits side by side elsewhere is stacked then.
 */
export const useNarrow = () => {
  const { width, fontScale } = useWindowDimensions();
  return width / fontScale <= narrowest;
};
