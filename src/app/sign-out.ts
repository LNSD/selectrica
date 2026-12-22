import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Exit } from 'effect';
import { useState } from 'react';
import { Alert } from 'react-native';
import {
  cancelLabel,
  confirmSignOutBody,
  confirmSignOutTitle,
  signOutLabel,
} from '../sign-in/messages';
import type { Withdrawal } from '../sign-in/session';
import { signOut } from '../sign-in/view';

/** Asks before signing out; it removes the account's data from the phone (prd-007, "Settings and updates"). */
const confirmSignOut = (onConfirm: () => void) =>
  Alert.alert(confirmSignOutTitle, confirmSignOutBody, [
    { text: cancelLabel, style: 'cancel' },
    { text: signOutLabel, style: 'destructive', onPress: onConfirm },
  ]);

/** Signing out after confirming, then sign-in, with whether a pasted token was withdrawn. */
export const useSignOut = () => {
  const navigation = useNavigation();
  const leave = useAtomSet(signOut, { mode: 'promiseExit' });
  const [signingOut, setSigningOut] = useState(false);
  const onSignOut = () =>
    confirmSignOut(async () => {
      setSigningOut(true);
      const exit = await leave();
      const withdrawal: Withdrawal = Exit.isSuccess(exit) ? exit.value : 'unconfirmed';
      // Signed out, sign-in is all that is left, with "Choose another server" under it.
      navigation.reset({ index: 0, routes: [{ name: 'SignIn', params: { withdrawal } }] });
    });
  return { signingOut, onSignOut };
};
