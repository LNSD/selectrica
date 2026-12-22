import { StackActions, useNavigation } from '@react-navigation/native';
import { useEffect } from 'react';

/**
 * Takes this screen's place with `to`, as a start or a screen whose session no longer fits does: Back does not return
 * to the screen it replaced.
 */
export const Replace = ({ to }: { readonly to: 'Workspace' | 'SignIn' | 'Setup' }) => {
  const navigation = useNavigation();
  useEffect(() => {
    navigation.dispatch(StackActions.replace(to));
  }, [navigation, to]);
  return null;
};
