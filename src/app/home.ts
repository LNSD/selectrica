import { Option } from 'effect';
import type { SessionView } from '../services/session';

/** The screen each session state belongs on. */
export type SessionHome = 'Setup' | 'SignIn' | 'Home';

/** Whether Home holds Welcome rather than the launcher: with no server, or one never signed in to. */
export const holdsWelcome = (session: SessionView) =>
  session.status === 'none' || (session.status === 'signed-out' && !session.connected);

/**
 * Where a session state belongs: setup with no server, sign-in with a server and no account, and Home once
 * signed in, or after a sign-in ended with the account's copy kept. A screen that cannot be filled hands over to it.
 */
export const homeOf = (session: SessionView): SessionHome => {
  switch (session.status) {
    case 'none':
      return 'Setup';
    // Sign-in opens while signing out goes on; one the phone stopped is told there, and finished.
    case 'signing-out':
      return 'SignIn';
    case 'signed-in':
      return 'Home';
    case 'signed-out':
      return Option.isSome(session.account) ? 'Home' : 'SignIn';
  }
};
