import { DateTime, Duration, Option } from 'effect';
import { type Failure, signInUnreadable } from '../../client/failure';
import { cloudUrl } from '../../client/server';
import { type FailureMessage, failureMessage } from '../request-state/messages';
import { selfHostedSteps } from '../setup/messages';

// Every text of sign-in and sign-out, in one place. No text carries a status code, the server's wording or a secret
// (prd-007, "Refresh and recover").

export const emailLabel = 'Email';
export const codeLabel = 'Code from the email';
export const tokenLabel = 'Personal access token';
export const sendCodeLabel = 'Email me a code';
export const signInLabel = 'Sign in';
export const resendLabel = 'Send a new code';
export const changeEmailLabel = 'Change the email';
export const useTokenLabel = 'Use a personal access token instead';
export const useEmailLabel = 'Use an emailed code instead';
export const emailedCodeLabel = 'Emailed code';
export const accessTokenLabel = 'Access token';
export const changeLabel = 'Change';
export const otherServerLabel = 'Choose another server';
export const signOutLabel = 'Sign out';
export const sendingText = 'Sending the code…';
export const checkingCodeText = 'Checking the code…';
export const checkingTokenText = 'Checking the token…';
export const signingOutText = 'Signing out…';

export const tokenIntro =
  'Paste a personal access token from your Multica account settings. It starts with mul_. The app never creates one.';

export const tokenHelper =
  'Paste one from your Multica account settings. The app never creates one.';
export const notEncryptedLabel = 'Not encrypted';
export const tokenPlaceholder = 'mul_…';

export const enterCodeHeading = 'Enter your code';
export const sentTo = (email: string) => `Sent to ${email}`;

export const codeSentTo = (email: string) => `Enter the code we sent to ${email}.`;

/** A wait of `left` ms in words, rounded up to ten seconds so that it never ends before the real one. */
const inWords = (left: number) => {
  const total = Math.ceil(left / 10_000) * 10;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return [
    ...(minutes > 0 ? [`${minutes} minute${minutes === 1 ? '' : 's'}`] : []),
    ...(seconds > 0 ? [`${seconds} seconds`] : []),
  ].join(' ');
};

/**
 * "Send a new code" as shown and as a screen reader says it, with the time left when it has to wait `left` ms. The
 * spoken time moves in steps of ten seconds: TalkBack says a focused control again each time its name changes.
 */
export const resendAction = (
  left: number | undefined,
): { readonly label: string; readonly name: string } => {
  if (left === undefined) return { label: resendLabel, name: resendLabel };
  // Rounded up, so it never says 0:00 while it still waits.
  const total = Math.ceil(left / 1000);
  const shown = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  return {
    label: `${resendLabel} in ${shown}`,
    name: `${resendLabel}, available in ${inWords(left)}`,
  };
};

export const enterEmail: FailureMessage = {
  what: 'Enter your email.',
  next: 'Type the email of your Multica account.',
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
export const sendFailure = (failure: Failure): FailureMessage => {
  switch (failure.kind) {
    case 'too-many-requests':
      // "Send a new code" shows the wait itself.
      return { what: 'A code was sent moments ago.', next: 'Enter that code.' };
    case 'not-accepted':
      return {
        what: 'The code could not be sent to this email.',
        next: 'Check the email, then try again.',
      };
    case 'not-allowed':
      // The reply does not say why, so neither does this: sign-up may be closed, the email not on the server's list or
      // the account disabled (adr-014 decision 2).
      return failure.reason === 'role'
        ? {
            what: 'The code could not be sent to this email.',
            next: 'Check the email, or try another one.',
          }
        : failureMessage(failure);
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

/** The server could not be reached with something the person entered, which is kept to send again. */
export const cannotBeReached = {
  what: 'The server cannot be reached',
  codeKept: 'Your code is still here and has not been used. Check your connection, then try again.',
  emailKept: 'Your email is still here. Check your connection, then try again.',
};

/** A code the server refused, told at the code field; "Send a new code" is below it. */
export const refusedCode = 'This code is wrong or has expired.';

export const secondStepHeading = 'Two-step verification';
export const authenticatorLabel = 'Code from your authenticator app';
export const recoveryLabel = 'Recovery code';
export const useRecoveryLabel = 'Use a recovery code';
export const useAuthenticatorLabel = 'Use your authenticator app';
export const startAgainLabel = 'Start again';

export const authenticatorIntro = (email: string) =>
  `Open your authenticator app and enter the code it shows for ${email}.`;
export const recoveryIntro = (email: string) =>
  `Enter one of the recovery codes you saved for ${email}. Each code works once.`;
/** For an account whose only other way is a passkey. */
export const passkeyNote =
  'This app cannot use your passkey. You can also start again and sign in with an access token.';

export const refusedAuthenticatorCode =
  'This code is wrong or has expired. Enter the one your app shows now.';
export const refusedRecoveryCode = 'This code is wrong or was used before.';

/** The server takes no more tries for this sign-in. */
export const secondStepOver: FailureMessage = {
  what: 'This sign-in has ended.',
  next: 'It took too long or had too many wrong codes. You are not signed in. Start again with a new emailed code.',
};

/** A failure of checking the second step, in sign-in's terms. */
export const secondStepFailure = (failure: Failure, now: DateTime.Utc): FailureMessage =>
  failure.kind === 'feature-turned-off'
    ? {
        what: 'This server cannot check authenticator codes now.',
        next: 'Use a recovery code instead.',
      }
    : signInFailure(failure, now);

/** A failure of checking a pasted token, in sign-in's terms (adr-014 decision 4). */
export const tokenFailure = (failure: Failure, now: DateTime.Utc): FailureMessage => {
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
        : signInFailure(failure, now);
    default:
      return signInFailure(failure, now);
  }
};

/**
 * Failures sign-in shares: a deleted or disabled account is told directly, with no prompt (adr-014 decision 12), and a
 * wait the server states is told as the time left at `now`, when it refused.
 */
export const signInFailure = (failure: Failure, now: DateTime.Utc): FailureMessage => {
  if (failure.kind === 'not-allowed' && failure.reason === 'account-deleted')
    return { what: 'This account has been deleted.', next: 'Sign in with another account.' };
  if (failure.kind !== 'too-many-requests') return failureMessage(failure);
  const { what, next } = failureMessage({ ...failure, retryAt: Option.none() });
  const left = Option.match(failure.retryAt, {
    onNone: () => 0,
    onSome: (at) => Duration.toMillis(DateTime.distance(now, at)),
  });
  return { what, next: left > 0 ? `Wait ${inWords(left)}, then try again.` : next };
};

export const promptTitle = 'Sign in again';
export const promptIntro =
  'Your sign-in has ended. What you were looking at is kept, and you return to it after signing in.';

export const confirmSignOutTitle = 'Sign out?';
export const confirmSignOutBody =
  'This removes your account, the server and what was loaded from this phone. Nothing changes on the server.';
/** For a pasted token, the one thing that sign-out asks of the server. */
export const confirmSignOutTokenBody = `${confirmSignOutBody} The app also asks the server to withdraw your access token.`;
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
/**
 * It names the server at `url`, which is no longer on the phone. It holds for a code sign-in too, as the phone cannot
 * always tell how a sign-in it failed to read was made.
 */
export const tokenMayWork = (url: string): FailureMessage => ({
  what: 'Signed out on this phone, but a pasted token may still work.',
  next: `${serverName(url)} did not confirm that a token was withdrawn. If you signed in with a pasted access token, withdraw it in your Multica account settings there, under personal access tokens.`,
});

/** The notice on arriving at the workspace. */
export const signedInAs = (email: string) => `Signed in as ${email}`;
export const accountOnServer = (url: string) => `On ${url}`;

const cloudName = 'Multica Cloud';

/** The server as sign-in names it: Multica Cloud, or the address the person confirmed. */
const serverName = (url: string) => (url === cloudUrl ? cloudName : url);

/** The heading of the sign-in screen: the server is on a line of its own. */
export const signInTo = (url: string) => `Sign in to\n${serverName(url)}`;

/** The way the person came, which the title bar of every sign-in page names. */
export const pathTitle = (url: string) => (url === cloudUrl ? cloudName : 'Self-hosted');

/** The steps of signing in to a server, and which of them the page is; none for a token on Cloud, which is one page. */
export const signInSteps = (
  url: string,
  page: 'email' | 'code' | 'token',
): { readonly names: ReadonlyArray<string>; readonly active: number } | undefined => {
  const cloud = url === cloudUrl;
  if (page === 'token') return cloud ? undefined : { names: ['Server', 'Token'], active: 1 };
  const names = cloud ? ['Email', 'Code'] : selfHostedSteps;
  return { names, active: names.indexOf(page === 'email' ? 'Email' : 'Code') };
};

/** The protected store could not be read: the sign-in is kept and authenticated requests wait. */
export const unreadableNotice: FailureMessage = failureMessage(signInUnreadable);
