/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { unreadableNotice } from '../../src/app/sign-in/messages';
import { json, testServerUrl } from '../../src/client/test-transport';
import workspacesReply from '../exchanges/fixtures/v0.19.2/OUT-002.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { goTo, inBar, openAccount, openFromMenu, press, record, routes, signOut } from './helpers';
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

beforeEach(() => phone.disconnect());
afterEach(async () => {
  vi.restoreAllMocks();
  await phone.reset();
});

const welcome = 'Multica Cloud';
const signInForm = `Sign in to ${testServerUrl}`;
const nothingSaved = 'Nothing saved for this screen';
const agentsOf = workspace.name;

describe('a screen opened by its link', () => {
  test.each<[string, keyof typeof states, string, string | RegExp]>([
    ['/setup', 'no server', 'Setup', welcome],
    ['/workspace', 'no server', 'Places:Chats', welcome],
    ['/workspace/switch', 'no server', 'Places:Chats', welcome],
    ['/account', 'no server', 'Places:Chats', welcome],
    ['/settings', 'no server', 'Places:Chats', welcome],
    ['/sign-in', 'no server', 'Setup', welcome],
    ['/sign-in/code', 'no server', 'Setup', welcome],
    ['/setup', 'a server and no sign-in', 'Setup', welcome],
    ['/setup/self-hosted', 'a server and no sign-in', 'SelfHosted', 'Server address'],
    ['/setup', 'signed in', 'Places:Chats', agentsOf],
    ['/setup/self-hosted', 'signed in', 'Places:Chats', agentsOf],
    ['/setup', 'a sign-in that ended, its copy kept', 'Places:Chats', agentsOf],
    ['/setup/self-hosted', 'a sign-in that ended, its copy kept', 'Places:Chats', agentsOf],
    ['/setup', 'a sign-in that ended, with no list saved', 'Places:Chats', nothingSaved],
    ['/workspace', 'a server and no sign-in', 'SignIn', signInForm],
    ['/workspace/switch', 'a server and no sign-in', 'SignIn', signInForm],
    ['/account', 'a server and no sign-in', 'SignIn', signInForm],
    ['/settings', 'a server and no sign-in', 'SignIn', signInForm],
    ['/sign-in', 'a server and no sign-in', 'SignIn', signInForm],
    ['/workspace', 'signed in', 'Places:Agents', agentsOf],
    ['/workspace/runtimes', 'no server', 'Places:Chats', welcome],
    ['/workspace/runtimes', 'a server and no sign-in', 'SignIn', signInForm],
    ['/workspace/runtimes', 'signed in', 'Places:Runtimes', agentsOf],
    ['/workspace/runtimes', 'signed in, with no list saved', 'Places:Runtimes', 'Try again'],
    ['/workspace/runtimes', 'a sign-in that ended, its copy kept', 'Places:Runtimes', agentsOf],
    ['/workspace', 'signed in, with no list saved', 'Places:Agents', 'Try again'],
    ['/workspace/switch', 'signed in', 'SwitchWorkspace', workspace.name],
    ['/account', 'signed in', 'Account', testAccount.email],
    ['/settings', 'signed in', 'Settings', testAccount.email],
    ['/sign-in', 'signed in', 'SignIn', signInForm],
    ['/workspace/switch', 'signed in, with no list saved', 'Places:Chats', 'Try again'],
    ['/workspace', 'a sign-in that ended, its copy kept', 'Places:Agents', agentsOf],
    ['/workspace/switch', 'a sign-in that ended, its copy kept', 'SwitchWorkspace', workspace.name],
    ['/account', 'a sign-in that ended, its copy kept', 'Account', testAccount.email],
    ['/settings', 'a sign-in that ended, its copy kept', 'Settings', testAccount.email],
    ['/sign-in', 'a sign-in that ended, its copy kept', 'SignIn', signInForm],
    ['/workspace/switch', 'a sign-in that ended, with no list saved', 'Places:Chats', nothingSaved],
  ])('%s with %s shows %s', async (path, state, route, shown) => {
    //* Given
    await states[state]();

    //* When
    await phone.start(path);
    await phone.pass('10 seconds');

    //* Then
    // A screen that shows an account has its place under it. With none to show, the app opens as a start does, on the
    // sign-in left unfinished over the pages that lead to it.
    const alone =
      ['Setup', 'SelfHosted'].includes(route) || route.startsWith('Places:') || path === '/sign-in';
    const start = route === 'SignIn' ? ['Setup', 'SelfHosted'] : ['Places:Chats'];
    expect(routes()).toEqual(alone ? [route] : [...start, route]);
    const found = [...screen.queryAllByText(shown), ...screen.queryAllByLabelText(shown)];
    expect(found).not.toHaveLength(0);
  });

  test.each<[keyof typeof states, number]>([
    ['a server and no sign-in', 1],
    ['signed in', 0],
    ['a sign-in that ended, its copy kept', 0],
    ['a sign-in that ended, with no list saved', 0],
  ])('/sign-in with %s offers another server %i times', async (state, times) => {
    //* Given
    await states[state]();

    //* When
    await phone.start('/sign-in');
    await phone.pass('10 seconds');

    //* Then
    expect(screen.getByText(signInForm)).toBeOnTheScreen();
    expect(screen.queryAllByRole('button', { name: 'Choose another server' })).toHaveLength(times);
  });

  test.each<[keyof typeof states, ReadonlyArray<string>, string]>([
    ['no server', ['Places:Chats'], welcome],
    ['a server and no sign-in', ['Setup', 'SelfHosted', 'SignIn'], signInForm],
  ])('/sign-in-again with %s hands over to %j', async (state, stack, shown) => {
    //* Given
    await states[state]();

    //* When
    await phone.start('/sign-in-again');
    await phone.pass('10 seconds');

    //* Then
    expect(routes()).toEqual(stack);
    expect(screen.getByText(shown)).toBeOnTheScreen();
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

  test('Team’s place offers to sign in again when the sign-in ended with no list saved', async () => {
    //* Given
    await ended();
    await phone.start('/workspace/team');
    expect(await screen.findByText(nothingSaved)).toBeOnTheScreen();
    expect(inBar('Signed out')).toBeOnTheScreen();

    //* When
    await press('Sign in again');

    //* Then
    expect(routes()).toEqual(['Places:Team', 'SignInAgain']);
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
      await screen.findByRole('button', { name: `${workspace.name}, Shown now` }),
    ).toBeOnTheScreen();
  });
});

describe('"Sign in again" opened by a cold link after a sign-in ended', () => {
  const pasteToken = async (token: string) => {
    const field = await screen.findByLabelText('Personal access token');
    await userEvent.clear(field);
    await userEvent.type(field, token);
    await press('Sign in');
    await phone.pass('1 second');
  };

  test('stays open with the copy kept when a token is refused, then lands on the workspace', async () => {
    //* Given
    await states['a sign-in that ended, its copy kept']();
    phone.reconnect();
    phone.answer('/api/workspaces', () => json(200, [workspace]));
    phone.answer('/api/agents', () => json(200, []));
    await phone.start('/sign-in-again');
    await press('Use a personal access token instead');
    expect(routes()).toEqual(['Places:Chats', 'SignInAgain']);
    const listKey = `environment/e0/account/${testAccount.id}/workspaces`;
    const kept = await AsyncStorage.getItem(listKey);
    phone.answer('/api/me', () => json(401, { error: 'invalid token' }));

    //* When
    await pasteToken('mul_refused000');

    //* Then
    expect(screen.getByText('The server refused this token.')).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Chats', 'SignInAgain']);
    expect(kept).not.toBeNull();
    expect(await AsyncStorage.getItem(listKey)).toBe(kept);

    //* When
    phone.answer('/api/me', () => json(200, testAccount));
    await pasteToken('mul_again00000');

    //* Then
    expect(routes()).toEqual(['Places:Chats']);
    expect(screen.getByText(agentsOf)).toBeOnTheScreen();
  });
});

describe('a hand-over', () => {
  test('from a link over an open screen, with no account, ends on Welcome', async () => {
    await phone.start('/about');
    await screen.findByRole('heading', { name: 'About this app' });
    await act(async () => openUrl('/account'));
    expect(routes()).toEqual(['Places:Chats']);
    expect(screen.getByText(welcome)).toBeOnTheScreen();
  });
});

describe('a link to a list or a place with no server chosen', () => {
  test.each(['/workspace', '/workspace/squads', '/workspace/autopilots'])(
    'to %s shows Welcome, from which Back leaves the app, cold and warm',
    async (path) => {
      await phone.start(path);
      await phone.pass('1 second');
      for (const _ of ['cold', 'warm']) {
        expect(screen.getByText(welcome)).toBeOnTheScreen();
        expect(navigation.canGoBack()).toBe(false);
        await act(async () => openUrl(path));
        await phone.pass('1 second');
      }
    },
  );
});

describe('a link to a signed-in screen during a first sign-in', () => {
  test.each(['/account', '/workspace', '/workspace/team', '/workspace/autopilots', '/'])(
    'to %s returns to the sign-in as it was left, with Welcome still under it',
    async (path) => {
      await phone.start('/');
      await press(/^Multica Cloud/);
      await phone.pass('1 second');
      const before = navigation.getRootState()?.routes.map(({ key }) => key);
      expect(routes()).toEqual(['Places:Chats', 'SignIn']);
      await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
      await act(async () => openUrl(path));
      expect(navigation.getRootState()?.routes.map(({ key }) => key)).toEqual(before);
      expect(screen.getByLabelText('Email')).toHaveDisplayValue('ada@example.com');
    },
  );
});

describe.each([
  ['Agents', /^Agents/, '/workspace'],
  ['Runtimes', /^Runtimes/, '/workspace/runtimes'],
  ['Skills', /^Skills/, '/workspace/skills'],
] as const)('a link with %s open', (route, button, path) => {
  test('to it or to / returns to the one already open', async () => {
    await states['signed in']();
    await phone.start('/workspace/team');
    await openFromMenu(button);
    const keys = () => navigation.getRootState()?.routes.map(({ key }) => key);
    const open = keys();
    await act(async () => navigation.navigate('About'));
    await act(async () => openUrl(path));
    expect(keys()).toEqual(open);
    expect(routes()).toEqual([`Places:${route}`]);
    await act(async () => openUrl(''));
    expect(keys()).toEqual(open);
    expect(screen.getByRole('heading', { name: 'Chats' })).toBeOnTheScreen();
  });
});

describe('a link to the agents over a screen that a link opened', () => {
  test('closes it, and leads back to the place under it', async () => {
    await states['signed in']();
    await phone.start('/about');
    await screen.findByRole('heading', { name: 'About this app' });
    await act(async () => openUrl('/workspace'));
    expect(routes()).toEqual(['Places:Agents']);
    await act(async () => navigation.goBack());
    expect(routes()).toEqual(['Places:Chats']);
    expect(navigation.canGoBack()).toBe(false);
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
    await phone.start('/');
    await openAccount();
    await signOut();
    await act(() => withdrawal.asked);
    // The words follow the indicator after a short delay.
    await phone.pass('1 second');
    return withdrawal;
  };

  /** Welcome alone, as on a new phone, with a server to choose. */
  const expectWelcomeAlone = () => {
    expect(routes()).toEqual(['Places:Chats']);
    expect(navigation.canGoBack()).toBe(false);
    expect(screen.getByRole('button', { name: /^Multica Cloud/ })).toBeEnabled();
    expect(screen.queryByText('Signing out…')).not.toBeOnTheScreen();
  };

  test('shows on Welcome, with no signed-in screen left, and ends there with a toast', async () => {
    const withdrawal = await signingOut();
    expect(routes()).toEqual(['Places:Chats']);
    expect(screen.getByText('Signing out…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Multica Cloud/ })).toBeDisabled();
    // The withdrawal is being sent.
    expect(screen.queryByText(/^Nothing is sent/)).not.toBeOnTheScreen();
    expect(screen.queryByText('You are signed out.')).not.toBeOnTheScreen();

    await withdrawal.release(() => json(401, {}));
    await phone.pass('1 second');
    expectWelcomeAlone();
    expect(screen.getByText('You are signed out.')).toBeOnTheScreen();
    // Its way in, its four seconds and its way out each begin when the one before has ended.
    for (const time of ['1 second', '4 seconds', '1 second'] as const) await phone.pass(time);
    expect(screen.queryByText('You are signed out.')).not.toBeOnTheScreen();
  });

  test.each(['/sign-in', '/sign-in/code', '/sign-in-again'])(
    'offers no sign-in to the server it is removing, through %s',
    async (path) => {
      //* Given
      const withdrawal = await signingOut();

      //* When
      await act(async () => openUrl(path));

      //* Then
      expect(routes()).toEqual(['Places:Chats']);
      expect(screen.queryByLabelText('Email')).not.toBeOnTheScreen();
      expect(screen.getByText('Signing out…')).toBeOnTheScreen();
      await withdrawal.release(() => json(401, {}));
    },
  );

  test('hands a signed-in screen opened by link over to Welcome', async () => {
    const withdrawal = await signingOut();
    await act(async () => openUrl('/workspace/switch'));
    expect(routes()).toEqual(['Places:Chats']);

    await withdrawal.release(() => json(401, {}));
    await phone.pass('1 second');
    expectWelcomeAlone();
    // It ended although the screen that asked for it is gone.
    expect([...secureStore.values()]).not.toContain('mul_test');
  });

  test('is finished by the next start when the app was closed, on Welcome', async () => {
    await signingOut();
    phone.answer('/api/tokens', () => json(401, {}));

    await phone.restart();
    await phone.pass('1 second');

    expectWelcomeAlone();
    expect([...secureStore.values()]).not.toContain('mul_test');
    expect((await AsyncStorage.getAllKeys()).filter((key) => key.includes('e0'))).toEqual([]);
  });
});

describe('a sign-out with no workspace', () => {
  test('ends on Welcome in place, and a server can be chosen at once', async () => {
    await signedIn();
    phone.reconnect();
    phone.answer('/api/workspaces', () => json(200, []));
    phone.answer('/api/tokens', () => json(401, {}));
    await phone.start('/');
    const home = navigation.getRootState()?.routes.map(({ key }) => key);

    await signOut();
    await phone.pass('1 second');

    expect(navigation.getRootState()?.routes.map(({ key }) => key)).toEqual(home);
    await press(/^Multica Cloud/);
    await phone.pass('1 second');
    expect(routes()).toEqual(['Places:Chats', 'SignIn']);
    expect(screen.getByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Choose another server' })).toBeNull();
  });
});

describe('a sign-in refused under an open screen', () => {
  test.each([
    ['SwitchWorkspace', workspace.name],
    ['Settings', testAccount.email],
    ['Account', testAccount.email],
    ['Agents', agentsOf],
    ['Runtimes', agentsOf],
    ['Team', agentsOf],
  ] as const)('keeps %s and what it shows', async (route, shown) => {
    //* Given
    await states['signed in']();
    phone.reconnect();
    phone.answer('/api/agents', () => json(200, []));
    const list = phone.hold('/api/workspaces');
    await phone.start();
    await act(() => list.asked);
    if (route === 'Team') await goTo(/^Team/);
    else
      await act(async () =>
        route === 'Agents' || route === 'Runtimes'
          ? navigation.navigate('Places', { screen: route })
          : navigation.navigate(route),
      );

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
});
