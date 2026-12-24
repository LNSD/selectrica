import { CommonActions, useIsFocused, useNavigation } from '@react-navigation/native';
import { useEffect } from 'react';
import type { SessionHome } from './home';
import { NothingYet } from './launch-screen';

/** Whether each screen is drawn inside `SignedIn`: with no account, one that is cannot be filled. */
const needsAccount: Readonly<Record<keyof ReactNavigation.RootParamList, boolean>> = {
  Home: false,
  Setup: false,
  SelfHosted: false,
  SignIn: false,
  SignInCode: false,
  SignInToReplacement: false,
  SignInToReplacementCode: false,
  SignInAgain: false,
  Workspace: true,
  Agent: true,
  SwitchWorkspace: true,
  Account: true,
  About: false,
  ServerCheck: false,
  Catalogue: false,
};

/**
 * Takes this screen's place with `to`, as a start or a screen whose session no longer fits does: Back does not return
 * to the screen it replaced, nor, once no account is left, to a signed-in screen under it. When `to` is already open
 * below, returns to it as the person left it, so a link to home never opens a second one. A screen under another waits
 * until it is in front, so the screen in front, such as the account while it signs out, is left alone.
 */
export const Replace = ({ to }: { readonly to: 'Home' | SessionHome }) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const accountGone = to === 'SignIn' || to === 'Setup';
    navigation.dispatch(({ routes }) => {
      const below = routes
        .slice(0, -1)
        .filter(({ name }) => !(accountGone && needsAccount[name]))
        .map(({ name, key, params }) => ({ name, key, params }));
      const open = below.findLastIndex(({ name }) => name === to);
      const next = open === -1 ? [...below, { name: to }] : below.slice(0, open + 1);
      return CommonActions.reset({ index: next.length - 1, routes: next });
    });
  }, [navigation, to, focused]);
  // One that waits its turn must not keep the launch screen over the screen in front.
  return focused ? <NothingYet /> : null;
};
