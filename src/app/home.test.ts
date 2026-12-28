/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { AccountId } from '../client/account';
import { EnvironmentKey } from '../services/environment/record';
import type { SessionView } from '../services/session';
import { holdsWelcome, homeOf } from './home';

const environment = EnvironmentKey.make('e0');
const url = 'https://multica.example.test';
const account = {
  id: AccountId.make('account-1'),
  name: 'Test Person',
  email: 'person@example.test',
};

const noServer: SessionView = { status: 'none', tokenMayWork: Option.none() };
const signedOut = (kept: boolean, connected: boolean): SessionView => ({
  status: 'signed-out',
  environment,
  url,
  account: kept ? Option.some(account) : Option.none(),
  connected,
});
const signedIn = (unreadable: boolean): SessionView => ({
  status: 'signed-in',
  environment,
  url,
  account,
  kind: unreadable ? Option.none() : Option.some('token'),
  unreadable,
});

describe('the home of a session', () => {
  it.each<[string, SessionView, string]>([
    ['with no server', noServer, 'Setup'],
    ['signed out before a first connection', signedOut(false, false), 'SignIn'],
    ['signed out after one', signedOut(false, true), 'SignIn'],
    ['signed out with the account kept', signedOut(true, true), 'Places'],
    [
      'signed out with the account kept and no connection recorded',
      signedOut(true, false),
      'Places',
    ],
    ['signing out', { status: 'signing-out', url, stopped: false }, 'Places'],
    ['with a sign-out the phone stopped', { status: 'signing-out', url, stopped: true }, 'Places'],
    ['signed in', signedIn(false), 'Places'],
    ['signed in with a sign-in the phone cannot read', signedIn(true), 'Places'],
  ])('%s is %3$s', (_name, session, home) => {
    expect(homeOf(session)).toBe(home);
  });
});

describe('Welcome in place of the places', () => {
  it.each<[string, SessionView, boolean]>([
    ['with no server', noServer, true],
    ['signed out before a first connection', signedOut(false, false), true],
    ['signed out after one', signedOut(false, true), false],
    ['signing out', { status: 'signing-out', url, stopped: false }, true],
    ['signed in', signedIn(false), false],
  ])('%s is %3$s', (_name, session, welcome) => {
    expect(holdsWelcome(session)).toBe(welcome);
  });
});
