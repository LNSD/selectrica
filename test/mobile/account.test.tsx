/** @module-tag integration */
import { screen, userEvent } from '@testing-library/react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { json } from '../../src/client/test-transport';
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { press, signInAgainOnAccount } from './helpers';
import { navigation } from './render-app';
import { secureStore } from './secure-store.setup';
import { signedIn, testAccount } from './signed-in';

// The Account screen over the app's own services: who is signed in, how the sign-in stands and what follows once it ended.

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
const me = '/api/me';
const person = `${testAccount.name}, ${testAccount.email}`;
const withToken = 'Signed in, With a personal access token';
const withCode = 'Signed in, With an emailed code';
const ended = 'Your sign-in has ended, What was loaded stays readable.';

/** Each part of a row's spoken `words` is also drawn, as the row builds the two apart. */
const expectDrawn = (words: string) => {
  for (const part of words.split(', ')) expect(screen.getByText(part)).toBeOnTheScreen();
};

const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
const isFor = (route: string) => () => expect(routes()).toEqual([route]);

/** A server that knows the account, on a phone with a sign-in of `kind`. */
const prepared = async (kind: 'session' | 'token') => {
  await signedIn({ kind });
  phone.answer('/api/workspaces', () => json(200, workspacesReply.response.body));
  phone.answer('/api/agents', () => json(200, []));
  phone.answer(me, () => json(200, testAccount));
};

/** Account open on a sign-in the server has refused, with the prompt that brought up closed. */
const openedEnded = async () => {
  await prepared('session');
  phone.answer('/api/workspaces', () => json(401, { error: 'invalid token' }));
  await phone.start('/account');
  await screen.findByRole('heading', { name: 'Sign in again' });
  await vi.waitFor(() => navigation.goBack());
  await vi.waitFor(isFor('Account'));
  await screen.findByLabelText(ended);
};

afterEach(async () => {
  vi.restoreAllMocks();
  await phone.reset();
});

describe('the Account screen', () => {
  test.each([
    ['an emailed code', 'session', withCode],
    ['a pasted token', 'token', withToken],
  ] as const)('names the person and says that they signed in with %s', async (_, kind, words) => {
    //* Given
    await prepared(kind);

    //* When
    await phone.start('/account');

    //* Then
    expect(await screen.findByLabelText(words)).toBeOnTheScreen();
    expect(screen.getByLabelText(person)).toBeOnTheScreen();
    expectDrawn(words);
    expectDrawn(person);
    expect(screen.getByText('TP', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByText(/multica\.test/)).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });

  test('says who is signed in and how from what is saved, after a start with no connection', async () => {
    //* Given
    await prepared('session');
    await phone.disconnect();

    //* When
    await phone.start('/account');
    await phone.pass('10 seconds');

    //* Then
    expect(screen.getByLabelText(person)).toBeOnTheScreen();
    expect(screen.getByLabelText(withCode)).toBeOnTheScreen();
  });

  test('still says that the person is signed in when the phone cannot read the sign-in', async () => {
    //* Given
    await prepared('token');
    vi.spyOn(secureStore, 'get').mockImplementation(() => {
      throw new Error('locked');
    });

    //* When
    await phone.start('/account');

    //* Then
    expect(await screen.findByLabelText(/^Signed in/)).toBeOnTheScreen();
    expect(screen.queryByLabelText(ended)).not.toBeOnTheScreen();
  });
});

describe('the Account screen once the sign-in has ended', () => {
  test('keeps the person named and signing out within reach', async () => {
    await openedEnded();

    expect(screen.getByLabelText(person)).toBeOnTheScreen();
    expectDrawn(ended);
    expectDrawn(person);
    expect(screen.queryByLabelText(/^Signed in/)).not.toBeOnTheScreen();
    await press('Sign out');
    expect(await screen.findByRole('heading', { name: 'Sign out?' })).toBeOnTheScreen();
  });

  test('says how the person signed in again, without being reopened', async () => {
    //* Given
    await openedEnded();
    const [opened] = navigation.getRootState()?.routes ?? [];
    phone.answer('/api/workspaces', () => json(200, workspacesReply.response.body));

    //* When
    await signInAgainOnAccount();
    await press('Use a personal access token instead');
    await userEvent.type(await screen.findByLabelText('Personal access token'), 'mul_again00000');
    await press('Sign in');
    await phone.pass('1 second');

    //* Then
    expect(navigation.getRootState()?.routes.map(({ key }) => key)).toEqual([opened?.key]);
    expect(screen.getByLabelText(withToken)).toBeOnTheScreen();
    expect(screen.queryByLabelText(ended)).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeOnTheScreen();
  });
});
