import { StackActions, useNavigation } from '@react-navigation/native';

/** Closes a sheet or prompt onto the screen under it, or onto the places when a cold link opened it over nothing. */
export const useClose = () => {
  const navigation = useNavigation();
  return () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.dispatch(StackActions.replace('Places'));
  };
};
