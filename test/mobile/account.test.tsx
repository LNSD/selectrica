/** @module-tag integration */
import { screen, userEvent } from '@testing-library/react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { json } from '../../src/client/test-transport';
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { press, signInAgainOnAccount, textsInFront } from './helpers';
import { navigation } from './render-app';
import { secureStore } from './secure-store.setup';
import { signedIn, testAccount } from './signed-in';

// The Account screen over the app's own services: who is signed in, how the sign-in stands and what follows once it ended.

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
const me = '/api/me';
const person = `${testAccount.name}, ${testAccount.email}`;
const withToken = 'Signed in with, A personal access token';
const withCode = 'Signed in with, An emailed code';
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

describe('what the server knows of the person', () => {
  const about = 'Backend lead. '.repeat(12).trim();
  const known = {
    ...testAccount,
    github_login: 'test-person',
    created_at: '2026-03-14T12:00:00Z',
    profile_description: about,
  };
  const joined = new Date(known.created_at).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  /** The words of the page's groups and its last row, in the order drawn. */
  const order = () =>
    textsInFront().filter((text) =>
      ['Signed in with', 'Joined', 'What agents are told about you', 'Sign out'].includes(text),
    );
  const opened = async (account: object) => {
    await prepared('session');
    phone.answer(me, () => json(200, account));
    await phone.start('/account');
    await phone.pass('1 second');
  };

  test('shows between how they signed in and signing out, with nothing to edit', async () => {
    await opened(known);

    expect(order()).toEqual([
      'Signed in with',
      'Joined',
      'What agents are told about you',
      'Sign out',
    ]);
    expect(screen.queryByText(/^(Sign-in|Details)$/)).not.toBeOnTheScreen();
    expect(screen.getByLabelText('GitHub, test-person')).toBeOnTheScreen();
    expect(screen.getByLabelText(`Joined, ${joined}`)).toBeOnTheScreen();
    expect(screen.getAllByRole('button').map(({ props }) => props.accessibilityLabel)).toEqual([
      'Show all',
      'Sign out',
    ]);
    expect(screen.root?.queryAll(({ type }) => type === 'TextInput')).toEqual([]);
    expect(phone.sent().filter((path) => path === me).length).toBeGreaterThan(0);
  });

  test('is cut at three lines until the whole text is asked for', async () => {
    await opened(known);
    expect(screen.getByText(about).props.numberOfLines).toBe(3);

    await press('Show all');

    expect(screen.getByText(about).props.numberOfLines).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
    expect(order().at(-1)).toBe('Sign out');
  });

  test('offers nothing more of a short text', async () => {
    await opened({ ...known, profile_description: 'Backend lead.' });

    expect(screen.getByText('Backend lead.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
  });

  test.each([
    ['only a GitHub account', { github_login: 'test-person' }, ['GitHub']],
    ['only a day', { github_login: null, created_at: known.created_at }, ['Joined']],
    ['a day it cannot read', { github_login: 'test-person', created_at: 'soon' }, ['GitHub']],
  ])('leaves out the row with no value when there is %s', async (_, fields, rows) => {
    await opened({ ...testAccount, ...fields });

    expect(textsInFront().filter((text) => ['GitHub', 'Joined'].includes(text))).toEqual(rows);
  });

  test('has how they signed in alone when the server gives nothing', async () => {
    await opened({
      ...testAccount,
      github_login: null,
      created_at: null,
      profile_description: ' ',
    });

    expect(order()).toEqual(['Signed in with', 'Sign out']);
  });

  test('stays once the sign-in has ended, under the way to sign in again', async () => {
    await opened(known);
    phone.answer('/api/workspaces', () => json(401, { error: 'invalid token' }));
    phone.answer(me, () => json(401, { error: 'invalid token' }));
    await phone.restart({ at: '/account' });
    await screen.findByRole('heading', { name: 'Sign in again' });
    await vi.waitFor(() => navigation.goBack());
    await vi.waitFor(isFor('Account'));

    expect(await screen.findByLabelText(ended)).toBeOnTheScreen();
    expect(screen.getByLabelText('GitHub, test-person')).toBeOnTheScreen();
    const texts = textsInFront();
    expect(texts.indexOf('Sign in again')).toBeLessThan(
      texts.indexOf('What agents are told about you'),
    );
    expect(order().at(-1)).toBe('Sign out');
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
