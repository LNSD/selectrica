import { Option } from 'effect';
import type { SessionView } from '../services/session';

/** The screen each session state belongs on. */
export type SessionHome = 'Setup' | 'SignIn' | 'Workspace';

/**
 * Where a session state belongs: setup with no server, sign-in with a server and no account, and the workspace once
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
      return 'Workspace';
    case 'signed-out':
      return Option.isSome(session.account) ? 'Workspace' : 'SignIn';
  }
};
