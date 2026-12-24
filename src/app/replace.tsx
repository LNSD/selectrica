import { StackActions, useIsFocused, useNavigation } from '@react-navigation/native';
import { useEffect } from 'react';
import { NothingYet } from './launch-screen';

/**
 * Takes this screen's place with `to`, as a start or a screen whose session no longer fits does: Back does not return
 * to the screen it replaced. When `to` is already open below, returns to it as the person left it, so a link to home
 * never opens a second one. A screen under another waits until it is in front, since replacing acts on the screen in
 * front, such as the account while it signs out.
 */
export const Replace = ({ to }: { readonly to: 'Home' | 'Workspace' | 'SignIn' | 'Setup' }) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) navigation.dispatch(StackActions.popTo(to));
  }, [navigation, to, focused]);
  // One that waits its turn must not keep the launch screen over the screen in front.
  return focused ? <NothingYet /> : null;
};
