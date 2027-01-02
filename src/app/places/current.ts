import { useNavigationState, useRoute } from '@react-navigation/native';

/**
 * Whether the place or list that asks is the current one, also under a screen or a sheet opened from it. A place stays as it was
 * left while another is current, so what it does as it opens, it does when this turns true.
 */
export const useIsCurrentPlace = () => {
  const { key } = useRoute();
  return useNavigationState(({ routes, index }) => routes[index]?.key === key);
};
