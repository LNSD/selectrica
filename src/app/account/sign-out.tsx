import { useAtomSet } from '@effect/atom-react';
import { Cause, Exit, Option } from 'effect';
import { useState } from 'react';
import { ConfirmationPrompt } from '../../design/confirmation-prompt';
import { signOut } from '../session';
import {
  cancelLabel,
  confirmSignOutBody,
  confirmSignOutTitle,
  confirmSignOutTokenBody,
  signOutLabel,
} from '../sign-in/messages';

/**
 * Signing out after confirming, `withToken` when the sign-in is a pasted token. `prompt` asks, and says what that removes
 * from the phone (prd-007, "Settings and updates"). Once it starts, no screen has an account to show, so each hands over
 * to the places, which say that it runs and then hold Welcome. `notStarted` says that the last try changed nothing.
 */
export const useSignOut = (withToken: boolean) => {
  const leave = useAtomSet(signOut, { mode: 'promiseExit' });
  const [asking, setAsking] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [notStarted, setNotStarted] = useState(false);
  const onSignOut = () => {
    // Not every control that calls this shows that a sign-out runs.
    if (!signingOut) setAsking(true);
  };
  const onConfirm = async () => {
    setAsking(false);
    setNotStarted(false);
    setSigningOut(true);
    const exit = await leave();
    const failure = Exit.isFailure(exit) ? Cause.findErrorOption(exit.cause) : Option.none();
    setNotStarted(Option.exists(failure, ({ _tag }) => _tag === 'SignOutNotStarted'));
    setSigningOut(false);
  };
  const prompt = (
    <ConfirmationPrompt
      open={asking}
      title={confirmSignOutTitle}
      body={withToken ? confirmSignOutTokenBody : confirmSignOutBody}
      confirmLabel={signOutLabel}
      cancelLabel={cancelLabel}
      onConfirm={onConfirm}
      onCancel={() => setAsking(false)}
    />
  );
  return { signingOut, notStarted, onSignOut, prompt };
};
