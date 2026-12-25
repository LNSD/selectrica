import { Option } from 'effect';
import type { Failure } from '../../client/failure';
import { cloudUrl } from '../../client/server';
import type { Problem as CheckProblem } from '../../client/server-check';
import type { Problem } from '../../services/connection-status';
import type { SignInKind } from '../../services/environment/environments';
import { type FailureMessage, failureMessage } from '../request-state/messages';
import { problemText } from '../setup/messages';

// The words of the connection bar and the Connection screen beside their titles, which the design system holds, and of a
// screen with nothing saved, in one place so a later change can revise them at once.

const savedCopiesOnly = 'Saved copies only';

/** The bar's line of detail. Only a self-hosted server can need a VPN. */
export const problemDetail = (problem: Problem, url: string) =>
  problem === 'server-unreachable' && url !== cloudUrl ? 'Check VPN or server.' : savedCopiesOnly;

export const tryingText = 'Trying…';

/** A screen that never loaded, while the reason is told over it. */
export const nothingSaved = {
  title: 'Nothing saved for this screen',
  offline: 'It loads when the connection is back.',
  signedOut: 'It loads once you sign in again.',
} as const;

export const checkNowLabel = 'Check now';
export const checkAgainLabel = 'Check again';
export const checkConnectionLabel = 'Check connection';
export const checkingText = 'Checking…';

/** What failed and what to do about it, as the status card tells it. */
export interface CauseText {
  readonly title: string;
  readonly body: string;
}

export const noNetworkText: CauseText = {
  title: 'This phone has no network',
  body: 'Turn on Wi-Fi or mobile data, or leave flight mode.',
};
export const signInEndedText: CauseText = {
  title: 'Your sign-in has ended',
  body: 'What was loaded stays readable.',
};

/** A failed check of the server in use, in setup's words. Its address is not being typed here, and Cloud needs no VPN. */
export const checkProblemText = (problem: CheckProblem, url: string): CauseText => {
  const { title, fix } = problemText(problem);
  if (problem.reason !== 'unreachable') return { title, body: fix };
  if (url === cloudUrl) return { title, body: 'Check that this phone is online.' };
  const certificate =
    problem.https === undefined
      ? ''
      : ' If it is, the server’s certificate may not be trusted by this phone.';
  return {
    title,
    body: `Check that this phone is online and on the same network or tailnet as the server.${certificate}`,
  };
};

/** A request's failure by its kind alone, which is all the record of requests keeps. */
export const endText = (end: Failure['kind']): FailureMessage => {
  switch (end) {
    case 'not-allowed':
      return failureMessage({ kind: end, reason: 'role', nextStep: 'none' });
    case 'too-many-requests':
      return failureMessage({ kind: end, retryAt: Option.none(), nextStep: 'wait' });
    case 'signed-out':
      return failureMessage({ kind: end, nextStep: 'sign-in-again' });
    case 'not-found':
    case 'not-accepted':
    case 'feature-turned-off':
      return failureMessage({ kind: end, nextStep: 'none' });
    default:
      return failureMessage({ kind: end, nextStep: 'try-again' });
  }
};

export const signInStep = {
  name: 'Sign-in',
  refused: 'The server refused it',
  stillSignedIn: 'Still signed in on this phone',
  unreadable: 'This phone could not read it. You are still signed in',
} as const;

export const signedInAsTitle = 'Signed in as';
export const lastSignedInAsTitle = 'Last signed in as';
export const signInKindText: { readonly [K in SignInKind]: string } = {
  session: 'With an emailed code',
  token: 'With a personal access token',
};

export const notReachedText = 'Not reached since the app opened';
