/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { AccountId } from '../client/account';
import { EnvironmentKey } from '../services/environment/record';
import type { SessionView } from '../services/session';
import { homeOf } from './home';

const environment = EnvironmentKey.make('e0');
const url = 'https://multica.example.test';
const account = {
  id: AccountId.make('account-1'),
  name: 'Test Person',
  email: 'person@example.test',
};

const signedOut = (kept: boolean, connected: boolean): SessionView => ({
  status: 'signed-out',
  environment,
  url,
  account: kept ? Option.some(account) : Option.none(),
  connected,
  tokenMayWork: false,
});
const signedIn = (unreadable: boolean): SessionView => ({
  status: 'signed-in',
  environment,
  url,
  account,
  unreadable,
});

describe('the home of a session', () => {
  it.each<[string, SessionView, string]>([
    ['with no server', { status: 'none' }, 'Setup'],
    ['signed out before a first connection', signedOut(false, false), 'SignIn'],
    ['signed out after one', signedOut(false, true), 'SignIn'],
    ['signed out with the account kept', signedOut(true, true), 'Workspace'],
    [
      'signed out with the account kept and no connection recorded',
      signedOut(true, false),
      'Workspace',
    ],
    ['signing out', { status: 'signing-out', url, stopped: false }, 'SignIn'],
    ['with a sign-out the phone stopped', { status: 'signing-out', url, stopped: true }, 'SignIn'],
    ['signed in', signedIn(false), 'Workspace'],
    ['signed in with a sign-in the phone cannot read', signedIn(true), 'Workspace'],
  ])('%s is %3$s', (_name, session, home) => {
    expect(homeOf(session)).toBe(home);
  });
});
