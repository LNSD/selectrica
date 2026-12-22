import { type DateTime, Option } from 'effect';
import { type Failure, signInUnreadable } from '../../client/failure';
import { type FailureMessage, failureMessage, timeOfDay } from '../request-state/messages';

// Every text of sign-in and sign-out, in one place. No text carries a status code, the server's wording or a secret
// (prd-007, "Refresh and recover").

export const emailLabel = 'Email';
export const codeLabel = 'Code from the email';
export const tokenLabel = 'Personal access token';
export const sendCodeLabel = 'Email me a code';
export const haveCodeLabel = 'I already have a code';
export const signInLabel = 'Sign in';
export const resendLabel = 'Send a new code';
export const changeEmailLabel = 'Change the email';
export const useTokenLabel = 'Use a personal access token instead';
export const useEmailLabel = 'Use an emailed code instead';
export const otherServerLabel = 'Choose another server';
export const signOutLabel = 'Sign out';
export const sendingText = 'Sending the code…';
export const checkingCodeText = 'Checking the code…';
export const checkingTokenText = 'Checking the token…';
export const signingOutText = 'Signing out…';

export const emailIntro = 'We will email you a code to sign in with.';
export const tokenIntro =
  'Paste a personal access token from your Multica account settings. It starts with mul_. The app never creates one.';

export const codeSentTo = (email: string) => `Enter the code we sent to ${email}.`;

/** When a new code may be asked for, at a time the phone's clock reads. */
export const resendAt = (at: DateTime.Utc) => `You can ask for a new code at ${timeOfDay(at)}.`;

export const enterEmail: FailureMessage = {
  what: 'Enter your email.',
  next: 'Type the email of your Multica account.',
};
export const enterCode: FailureMessage = {
  what: 'Enter the code.',
  next: 'Paste or type the code from the email.',
};
export const enterToken: FailureMessage = {
  what: 'Paste a token.',
  next: 'Copy a personal access token from your Multica account settings.',
};
export const notAToken: FailureMessage = {
  what: 'This is not a personal access token.',
  next: 'A personal access token starts with mul_. Check what you pasted.',
};

/** A failure of asking for a code, in sign-in's terms. */
export const sendFailure = (
  failure: Failure,
  waitUntil: Option.Option<DateTime.Utc>,
): FailureMessage => {
  switch (failure.kind) {
    case 'too-many-requests':
      return {
        what: 'A code was sent moments ago.',
        next: Option.match(waitUntil, {
          onNone: () => 'Enter that code, or wait a minute and ask for a new one.',
          onSome: (at) => `Enter that code. ${resendAt(at)}`,
        }),
      };
    case 'not-accepted':
      return {
        what: 'The code could not be sent to this email.',
        next: 'Check the email, then try again.',
      };
    case 'server-problem':
    case 'unreadable':
      return {
        what: 'The code could not be sent. The server had a problem delivering it.',
        next: 'Try again in a moment.',
      };
    default:
      return failureMessage(failure);
  }
};

/** A failure of checking a code, in sign-in's terms. */
export const verifyFailure = (failure: Failure): FailureMessage =>
  failure.kind === 'not-accepted'
    ? {
        what: 'This code is wrong or has expired.',
        next: 'Check the code in the email, or ask for a new one.',
      }
    : signInFailure(failure);

/** A failure of checking a pasted token, in sign-in's terms (adr-014 decision 4). */
export const tokenFailure = (failure: Failure): FailureMessage => {
  switch (failure.kind) {
    case 'signed-out':
      return {
        what: 'The server refused this token.',
        next: 'It may be mistyped, expired or withdrawn. Paste another token.',
      };
    case 'not-allowed':
      return failure.reason === 'role'
        ? {
            what: 'This token does not allow use from the app.',
            next: 'Paste a token with full access to your account.',
          }
        : signInFailure(failure);
    default:
      return signInFailure(failure);
  }
};

/** Failures sign-in shares: a deleted or disabled account is told directly, with no prompt (adr-014 decision 12). */
const signInFailure = (failure: Failure): FailureMessage => {
  if (failure.kind === 'not-allowed' && failure.reason === 'account-deleted')
    return { what: 'This account has been deleted.', next: 'Sign in with another account.' };
  return failureMessage(failure);
};

export const signedOutNotice: FailureMessage = {
  what: 'You are signed out.',
  next: 'What was loaded stays readable here. Sign in again to refresh it.',
};

export const promptTitle = 'Sign in again';
export const promptIntro =
  'Your sign-in has ended. What you were looking at is kept, and you return to it after signing in.';

export const confirmSignOutTitle = 'Sign out?';
export const confirmSignOutBody =
  'This removes your account and its data from this phone. The server stays remembered.';
export const cancelLabel = 'Cancel';

/** The phone could not record the sign-out, so nothing was removed. */
export const signOutNotStarted: FailureMessage = {
  what: 'This phone could not start signing out. Nothing changed.',
  next: 'Your account and its data are still here. Unlock the phone and check that it has free space, then sign out again.',
};
/** The sign-out started, and the phone failed before the sign-in was removed. */
export const signOutUnfinished: FailureMessage = {
  what: 'Signing out is not finished.',
  next: 'Your sign-in may still be stored on this phone, but the app no longer uses it. Keep the phone unlocked and try again. The app also tries when you return to it.',
};

/** The server accepted the sign-in, and the phone failed to keep it. */
export const signInNotSaved: FailureMessage = {
  what: 'This phone could not save your sign-in.',
  next: "The server accepted it, but the phone's storage failed. Unlock the phone and check that it has free space, then try again.",
};
export const startOverLabel = 'Start sign-in over';
export const savingSignInText = 'Saving your sign-in…';

export const signedOutDone = 'You are signed out.';
export const tokenMayWork: FailureMessage = {
  what: 'Signed out on this phone, but the token may still work.',
  next: 'The server could not confirm it was withdrawn. Withdraw it in your Multica account settings, under personal access tokens.',
};

export const signedInAs = (name: string, email: string) => `Signed in as ${name} (${email})`;
export const accountOnServer = (url: string) => `On ${url}`;

/** The heading of the sign-in screen. */
export const signInTo = (url: string) => `Sign in to ${url}`;

/** The protected store could not be read: the sign-in is kept and authenticated requests wait. */
export const unreadableNotice: FailureMessage = failureMessage(signInUnreadable);
