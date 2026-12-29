import { Option } from 'effect';
import type { SessionView } from '../services/session';

/** The screen each session state belongs on. */
export type SessionHome = 'Setup' | 'SignIn' | 'Places';

/**
 * Whether the places hold Welcome in place of themselves: with no server, one being removed by a sign-out, or one never
 * signed in to.
 */
export const holdsWelcome = (session: SessionView) =>
  session.status === 'none' ||
  session.status === 'signing-out' ||
  (session.status === 'signed-out' && !session.connected);

/**
 * Where a session state belongs: setup with no server, sign-in with a server and no account, and the places once
 * signed in, or after a sign-in ended with the account's copy kept. The places also hold a sign-out, from its start to the
 * Welcome it ends on. A screen that cannot be filled hands over to it.
 */
export const homeOf = (session: SessionView): SessionHome => {
  switch (session.status) {
    case 'none':
      return 'Setup';
    case 'signing-out':
    case 'signed-in':
      return 'Places';
    case 'signed-out':
      return Option.isSome(session.account) ? 'Places' : 'SignIn';
  }
};
