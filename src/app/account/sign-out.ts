import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Cause, Exit, Option } from 'effect';
import { useState } from 'react';
import { Alert } from 'react-native';
import { signOut } from '../session';
import {
  cancelLabel,
  confirmSignOutBody,
  confirmSignOutTitle,
  signOutLabel,
} from '../sign-in/messages';

/** Asks before signing out; it removes the account's data from the phone (prd-007, "Settings and updates"). */
const confirmSignOut = (onConfirm: () => void) =>
  Alert.alert(confirmSignOutTitle, confirmSignOutBody, [
    { text: cancelLabel, style: 'cancel' },
    { text: signOutLabel, style: 'destructive', onPress: onConfirm },
  ]);

/** Signing out after confirming, then sign-in. `notStarted` says that the last try changed nothing. */
export const useSignOut = () => {
  const navigation = useNavigation();
  const leave = useAtomSet(signOut, { mode: 'promiseExit' });
  const [signingOut, setSigningOut] = useState(false);
  const [notStarted, setNotStarted] = useState(false);
  const onSignOut = () =>
    confirmSignOut(async () => {
      setNotStarted(false);
      setSigningOut(true);
      const exit = await leave();
      if (Exit.isFailure(exit)) {
        const failure = Cause.findErrorOption(exit.cause);
        if (Option.isSome(failure) && failure.value._tag === 'SignOutNotStarted') {
          setNotStarted(true);
          setSigningOut(false);
          return;
        }
      }
      // The person may have gone elsewhere while the server was asked.
      if (!navigation.isFocused()) return setSigningOut(false);
      // Signed out, sign-in is all that is left, with "Choose another server" under it. A sign-out that did not end
      // opens where the session now stands.
      navigation.reset({
        index: 0,
        routes: [
          Exit.isSuccess(exit) ? { name: 'SignIn', params: { signedOut: true } } : { name: 'Home' },
        ],
      });
    });
  return { signingOut, notStarted, onSignOut };
};
