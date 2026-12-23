import { StackActions, useIsFocused, useNavigation } from '@react-navigation/native';
import { useEffect } from 'react';

/**
 * Takes this screen's place with `to`, as a start or a screen whose session no longer fits does: Back does not return
 * to the screen it replaced. A screen under another waits until it is in front, since replacing acts on the screen in
 * front, such as the account while it signs out.
 */
export const Replace = ({ to }: { readonly to: 'Home' | 'Workspace' | 'SignIn' | 'Setup' }) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) navigation.dispatch(StackActions.replace(to));
  }, [navigation, to, focused]);
  return null;
};
