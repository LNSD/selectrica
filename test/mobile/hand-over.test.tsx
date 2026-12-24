/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { unreadableNotice } from '../../src/app/sign-in/messages';
import { json, testServerUrl } from '../../src/client/test-transport';
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { press, record } from './helpers';
import { navigation, openUrl } from './render-app';
import { secureStore } from './secure-store.setup';
import { remembered, signedIn, testAccount } from './signed-in';

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
const [workspace] = workspacesReply.response.body;

const saveList = () =>
  AsyncStorage.setItem(
    `environment/e0/account/${testAccount.id}/workspaces`,
    record({
      workspaces: [{ id: workspace.id, name: workspace.name, slug: workspace.slug }],
      unreadable: 0,
      loadedAt: Date.now(),
    }),
  );

/** The sign-in was refused earlier: its account and what was loaded are kept. */
const ended = async () => {
  await signedIn();
  await AsyncStorage.removeItem('environment/e0/sign-in');
  secureStore.clear();
};

const states = {
  'no server': async () => {},
  'a server and no sign-in': remembered,
  'signed in': async () => {
    await signedIn();
    await saveList();
  },
  'signed in, with no list saved': () => signedIn(),
  'a sign-in that ended, its copy kept': async () => {
    await ended();
    await saveList();
  },
  'a sign-in that ended, with no list saved': ended,
};

const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
const confirmSignOut = () =>
  vi
    .spyOn(Alert, 'alert')
    .mockImplementation((_title, _body, buttons) =>
      buttons?.find(({ style }) => style === 'destructive')?.onPress?.(),
    );

beforeEach(() => phone.disconnect());
afterEach(async () => {
  vi.restoreAllMocks();
  await phone.reset();
});

const welcome = 'Multica Cloud';
const signInForm = `Sign in to ${testServerUrl}`;
const notLoaded = /^Your workspaces have not been loaded yet/;
const agentsOf = `Workspace: ${workspace.name}. Switch workspace`;

describe('a screen opened by its link', () => {
  test.each<[string, keyof typeof states, string, string | RegExp]>([
    ['/setup', 'no server', 'Setup', welcome],
    ['/workspace', 'no server', 'Setup', welcome],
    ['/workspace/switch', 'no server', 'Setup', welcome],
    ['/account', 'no server', 'Setup', welcome],
    ['/sign-in', 'no server', 'Setup', welcome],
    ['/sign-in/code', 'no server', 'Setup', welcome],
    ['/setup', 'a server and no sign-in', 'Setup', welcome],
    ['/workspace', 'a server and no sign-in', 'SignIn', signInForm],
    ['/workspace/switch', 'a server and no sign-in', 'SignIn', signInForm],
    ['/account', 'a server and no sign-in', 'SignIn', signInForm],
    ['/sign-in', 'a server and no sign-in', 'SignIn', signInForm],
    ['/workspace', 'signed in', 'Workspace', agentsOf],
    ['/workspace/switch', 'signed in', 'SwitchWorkspace', workspace.name],
    ['/account', 'signed in', 'Account', testAccount.email],
    ['/sign-in', 'signed in', 'SignIn', signInForm],
    ['/workspace/switch', 'signed in, with no list saved', 'Workspace', 'Try again'],
    ['/workspace', 'a sign-in that ended, its copy kept', 'Workspace', agentsOf],
    ['/workspace/switch', 'a sign-in that ended, its copy kept', 'SwitchWorkspace', workspace.name],
    ['/account', 'a sign-in that ended, its copy kept', 'Account', testAccount.email],
    ['/sign-in', 'a sign-in that ended, its copy kept', 'SignIn', signInForm],
    ['/workspace/switch', 'a sign-in that ended, with no list saved', 'Workspace', notLoaded],
  ])('%s with %s shows %s', async (path, state, route, shown) => {
    //* Given
    await states[state]();

    //* When
    await phone.start(path);
    await phone.pass('10 seconds');

    //* Then
    expect(routes()).toEqual([route]);
    const found = [...screen.queryAllByText(shown), ...screen.queryAllByLabelText(shown)];
    expect(found).not.toHaveLength(0);
  });

  // A defect, marked until it is fixed: the prompt opens and says that a sign-in ended, where there was none to end.
  test.fails.each<[keyof typeof states, string]>([
    ['no server', 'Setup'],
    ['a server and no sign-in', 'SignIn'],
  ])('/sign-in-again with %s hands over to %s', async (state, route) => {
    //* Given
    await states[state]();

    //* When
    await phone.start('/sign-in-again');
    await phone.pass('10 seconds');

    //* Then
    expect(routes()).toEqual([route]);
  });

  test.each([
    ['/account', 'says that the sign-in cannot be read when the protected store fails', 1],
    ['/account', 'says nothing of a sign-in it can read', 0],
    // Told of the session, then of the agents, which were never loaded.
    ['/workspace', 'says that the sign-in cannot be read when the protected store fails', 2],
    ['/workspace', 'says nothing of a sign-in it can read', 0],
  ])('%s %s', async (path, _name, times) => {
    //* Given
    await states['signed in']();
    if (times > 0)
      vi.spyOn(secureStore, 'get').mockImplementation(() => {
        throw new Error('The protected store is locked');
      });

    //* When
    await phone.start(path);
    await phone.pass('10 seconds');

    //* Then
    const shown = path === '/account' ? testAccount.email : agentsOf;
    const content = [...screen.queryAllByText(shown), ...screen.queryAllByLabelText(shown)];
    expect(content).not.toHaveLength(0);
    expect(screen.queryAllByText(unreadableNotice.what)).toHaveLength(times);
  });

  test('the workspace offers to sign in again when the sign-in ended with no list saved', async () => {
    //* Given
    await ended();
    await phone.start('/workspace');
    expect(await screen.findByText(notLoaded)).toBeOnTheScreen();
    expect(screen.getByText('You are signed out.')).toBeOnTheScreen();

    //* When
    await press('Sign in again');

    //* Then
    expect(routes()).toEqual(['Workspace', 'SignInAgain']);
  });

  test('the picker says that a first list loads, then shows it', async () => {
    //* Given
    await signedIn();
    phone.reconnect();
    phone.answer('/api/agents', () => json(200, []));
    const list = phone.hold('/api/workspaces');

    //* When
    await phone.start('/workspace/switch');
    await act(() => list.asked);

    //* Then
    expect(await screen.findByText('Loading your workspaces…')).toBeOnTheScreen();
    await list.release(() => json(200, [workspace]));
    expect(
      await screen.findByRole('radio', { name: new RegExp(workspace.name) }),
    ).toBeOnTheScreen();
  });
});

describe('a hand-over', () => {
  test('from a link over an open screen keeps that screen under the home', async () => {
    await phone.start('/about');
    await screen.findByRole('heading', { name: 'About' });
    await act(async () => openUrl('/account'));
    expect(routes()).toEqual(['About', 'Setup']);
  });
});

describe('a sign-out still running', () => {
  /** On the account, asked to sign out, while the server holds the token's withdrawal. */
  const signingOut = async () => {
    await states['signed in']();
    phone.reconnect();
    phone.answer('/api/workspaces', () => json(200, [workspace]));
    phone.answer('/api/agents', () => json(200, []));
    const withdrawal = phone.hold('/api/tokens');
    confirmSignOut();
    await phone.start('/');
    await press(/^Account/);
    await press('Sign out');
    await act(() => withdrawal.asked);
    // The words follow the indicator after a short delay.
    await phone.pass('1 second');
    return withdrawal;
  };

  test('shows on the account, never sign-in, until it ends there', async () => {
    const withdrawal = await signingOut();
    expect(routes()).toEqual(['Workspace', 'Account']);
    expect(screen.getByText('Signing out…')).toBeOnTheScreen();

    await withdrawal.release(() => json(401, {}));
    await phone.pass('1 second');
    expect(routes()).toEqual(['SignIn']);
    expect(screen.getByText(signInForm)).toBeOnTheScreen();
  });

  test('hands the picker over to sign-in, with no signed-in screen left under it', async () => {
    const withdrawal = await signingOut();
    await act(async () => openUrl('/workspace/switch'));
    expect(routes()).toEqual(['SignIn']);

    await withdrawal.release(() => json(401, {}));
    await phone.pass('1 second');
    expect(routes()).toEqual(['SignIn']);
    expect(screen.getByText(signInForm)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Choose another server' })).toBeOnTheScreen();
    // It ended although the screen that asked for it is gone.
    expect([...secureStore.values()]).not.toContain('mul_test');
  });
});

describe('a sign-out from the workspace', () => {
  test('shows there, never sign-in, until it ends', async () => {
    await signedIn();
    phone.reconnect();
    phone.answer('/api/workspaces', () => json(200, []));
    const withdrawal = phone.hold('/api/tokens');
    confirmSignOut();
    await phone.start('/workspace');
    await press('Sign out');
    await act(() => withdrawal.asked);
    // The words follow the indicator after a short delay.
    await phone.pass('1 second');
    expect(routes()).toEqual(['Workspace']);
    expect(screen.getByText('Signing out…')).toBeOnTheScreen();

    await withdrawal.release(() => json(401, {}));
    await phone.pass('1 second');
    expect(routes()).toEqual(['SignIn']);
  });
});

describe('a sign-in refused under an open screen', () => {
  test.each([
    ['SwitchWorkspace', workspace.name],
    ['Account', testAccount.email],
    ['Workspace', agentsOf],
  ] as const)('keeps %s and what it shows', async (route, shown) => {
    //* Given
    await states['signed in']();
    phone.reconnect();
    phone.answer('/api/agents', () => json(200, []));
    const list = phone.hold('/api/workspaces');
    await phone.start('/workspace');
    await act(() => list.asked);
    if (route !== 'Workspace') await act(async () => navigation.navigate(route));

    //* When
    await list.release(() => json(401, {}));
    await phone.pass('1 second');

    //* Then
    expect(routes()?.at(-1)).toBe('SignInAgain');
    await act(async () => navigation.goBack());
    expect(navigation.getCurrentRoute()?.name).toBe(route);
    const found = [...screen.queryAllByText(shown), ...screen.queryAllByLabelText(shown)];
    expect(found).not.toHaveLength(0);
  });
});

describe('a first server chosen on a phone slow to read its session', () => {
  test('opens sign-in, never setup again', async () => {
    //* Given
    await phone.start('/setup');
    const reached = vi.fn();
    const released = Promise.withResolvers<void>();
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (name) => {
      if (name.endsWith('/sign-out')) {
        reached();
        await released.promise;
      }
      return (await AsyncStorage.multiGet([name]))[0]?.[1] ?? null;
    });

    //* When
    await press(/^Multica Cloud/);
    await phone.pass('1 second');
    expect(reached).toHaveBeenCalled();
    await act(async () => released.resolve());
    await phone.pass('1 second');

    //* Then
    expect(routes()).toEqual(['Setup', 'SignIn']);
    expect(screen.getByText('Sign in to Multica Cloud')).toBeOnTheScreen();
  });

  test('opens sign-in when chosen while the app still starts', async () => {
    //* Given
    vi.useFakeTimers();
    let reading = 0;
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (name) => {
      reading += 1;
      await new Promise((resolve) => setTimeout(resolve, 300));
      reading -= 1;
      return (await AsyncStorage.multiGet([name]))[0]?.[1] ?? null;
    });
    await phone.start('/setup');
    const cloud = await screen.findByRole('button', { name: /^Multica Cloud/ });
    expect(reading).toBeGreaterThan(0);

    //* When
    await userEvent.press(cloud);
    await phone.pass('10 seconds');

    //* Then
    expect(routes()).toEqual(['Setup', 'SignIn']);
    expect(screen.getByText('Sign in to Multica Cloud')).toBeOnTheScreen();
  });
});
