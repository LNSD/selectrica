/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { appClientLayer, transportFailure } from '../../src/client/test-transport';
import { openFromMenu, record, routes, titleBarShows } from './helpers';
import { navigation, openUrl, renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { remembered, signedIn } from './signed-in';

// Every request fails, so a screen shows its own state and nothing leaves the test.
const offline = appClientLayer(transportFailure);

/** Signed in, with a workspace the phone holds. */
const signedInWithWorkspace = async () => {
  await signedIn();
  await AsyncStorage.setItem(
    'environment/e0/account/account-1/workspaces',
    record({
      workspaces: [{ id: 'a', name: 'Acme', slug: 'acme' }],
      unreadable: 0,
      loadedAt: 0,
    }),
  );
};

const openAt = (initialUrl: string | Promise<string>) => renderApp({ initialUrl, client: offline });

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// Each multica:// path opens its screen under its title (adr-017 decision 3).
describe('a multica:// link', () => {
  test.each([
    ['/setup/self-hosted', 'SelfHosted', 'Self-hosted'],
    ['/about', 'About', 'About this app'],
    ['/dev/catalogue', 'Catalogue', 'Catalogue'],
  ])('to %s opens %s', async (path, route, title) => {
    await openAt(path);
    expect(await screen.findByRole('heading', { name: title })).toBeOnTheScreen();
    expect(titleBarShows(title)).toBe(true);
    expect(navigation.getCurrentRoute()?.name).toBe(route);
  });

  test('opens its screen however long Android takes to hand it over', async () => {
    const link = Promise.withResolvers<string>();
    await openAt(link.promise);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(navigation.isReady()).toBe(false);
    await act(async () => link.resolve('/about'));
    expect(await screen.findByRole('heading', { name: 'About this app' })).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Chats', 'About']);
  });

  test('to / opens Welcome in the places, with no account', async () => {
    await openAt('/');
    expect(await screen.findByRole('heading', { name: 'Connect to Multica' })).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Chats']);
  });

  test('to a path that matches no screen does too', async () => {
    await openAt('/nowhere/at-all');
    expect(await screen.findByRole('heading', { name: 'Connect to Multica' })).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Chats']);
  });

  test('to a screen has the places under it', async () => {
    await openAt('/about');
    await screen.findByRole('heading', { name: 'About this app' });
    expect(routes()).toEqual(['Places:Chats', 'About']);
    await act(async () => navigation.navigate('Catalogue'));
    expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeOnTheScreen();
    await act(async () => navigation.goBack());
    expect(await screen.findByRole('heading', { name: 'About this app' })).toBeOnTheScreen();
  });
});

// A link that arrives while the app is open lands on one screen, never on a second set of places.
describe('a multica:// link to the app already open', () => {
  const onServerStep = async () => {
    await openAt('/');
    await screen.findByRole('heading', { name: 'Connect to Multica' });
    await act(async () => navigation.navigate('SelfHosted'));
    await screen.findByRole('heading', { name: 'Self-hosted' });
  };
  test.each(['/nowhere', '/', ''])('to %j returns to the places already open', async (path) => {
    await onServerStep();
    const home = navigation.getRootState()?.routes[0]?.key;
    await act(async () => openUrl(path));
    expect(routes()).toEqual(['Places:Chats']);
    // The same home, with what the person typed, not a new one in its place.
    expect(navigation.getRootState()?.routes[0]?.key).toBe(home);
  });

  test('to a screen opens it over the one the person is on', async () => {
    await onServerStep();
    await act(async () => openUrl('/about'));
    expect(routes()).toEqual(['Places:Chats', 'SelfHosted', 'About']);
    await act(async () => navigation.goBack());
    expect(navigation.getCurrentRoute()?.name).toBe('SelfHosted');
  });
});

// Multica's own apps use the scheme too, and hand over a sign-in in a link that Android can bring here.
describe("a link meant for one of Multica's own apps", () => {
  const link = '/auth/callback?token=handed-over&nonce=one-time';
  /** All the app holds or has printed since `consoles`. */
  const kept = async (printed: ReturnType<typeof consoles>) =>
    JSON.stringify([
      printed.map((spy) => spy.mock.calls),
      navigation.getRootState(),
      await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()),
      [...secureStore],
    ]);
  const consoles = () =>
    (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));

  const people = [
    ['signed in', signedInWithWorkspace, 'Chats'],
    ['signed out', async () => {}, 'Connect to Multica'],
  ] as const;

  test.each(people)(
    'opens the places on a cold start, %s, and keeps nothing',
    async (_, phone, title) => {
      await phone();
      const printed = consoles();
      await openAt(link);
      expect(await screen.findByRole('heading', { name: title })).toBeOnTheScreen();
      expect(routes()).toEqual(['Places:Chats']);
      expect(await kept(printed)).not.toMatch(/handed-over|one-time|auth\/callback/);
    },
  );

  test.each(people)(
    'opens the places over a page, %s, and keeps nothing',
    async (_, phone, title) => {
      await phone();
      const printed = consoles();
      await openAt('/');
      await screen.findByRole('heading', { name: title });
      await act(async () => navigation.navigate('About'));
      await act(async () => openUrl(link));
      expect(await screen.findByRole('heading', { name: title })).toBeOnTheScreen();
      expect(routes()).toEqual(['Places:Chats']);
      expect(await kept(printed)).not.toMatch(/handed-over|one-time|auth\/callback/);
    },
  );
});

// With only a sign-in left to do, the start left no places in the stack, and the link returns to the screen that took
// their place.
describe('a link to home once a server is chosen', () => {
  const home = ['/', '', '/nowhere'];
  const stack = () => navigation.getRootState()?.routes.map(({ name, key }) => ({ name, key }));
  /** React Navigation reports an action no navigator handled as an error, in development only. */
  const unhandled = () => vi.spyOn(console, 'error');

  test.each(home)('to %j keeps the one opening place', async (path) => {
    await signedInWithWorkspace();
    const errors = unhandled();
    await openAt('/');
    await screen.findByRole('heading', { name: 'Chats' });
    const before = stack();
    expect(routes()).toEqual(['Places:Chats']);
    await act(async () => openUrl(path));
    expect(stack()).toEqual(before);
    expect(errors).not.toHaveBeenCalled();
  });

  test.each(home)('to %j closes the screens over it, and again changes nothing', async (path) => {
    await signedInWithWorkspace();
    const errors = unhandled();
    await openAt('/');
    await screen.findByRole('heading', { name: 'Chats' });
    const before = stack();
    await openFromMenu(/^Settings/);
    await screen.findByRole('heading', { name: 'Settings' });
    await act(async () => navigation.navigate('About'));
    expect(routes()).toEqual(['Places:Chats', 'Settings', 'About']);
    await act(async () => openUrl(path));
    expect(stack()).toEqual(before);
    await act(async () => openUrl(path));
    expect(stack()).toEqual(before);
    expect(screen.getByRole('heading', { name: 'Chats' })).toBeOnTheScreen();
    expect(errors).not.toHaveBeenCalled();
  });

  test.each(home)(
    'to %j, signed out with the server kept, stays on the one sign-in',
    async (path) => {
      await remembered();
      // A sign-in that ended leaves the first connection recorded, so the start opens sign-in, not setup.
      await AsyncStorage.setItem('first-connection', record(true));
      const errors = unhandled();
      await openAt('/');
      await screen.findByRole('button', { name: 'Choose another server' });
      await userEvent.press(screen.getByRole('radio', { name: 'Access token' }));
      await userEvent.type(screen.getByLabelText('Personal access token'), 'mul_typed');
      const before = stack();
      expect(routes()).toEqual(['SignIn']);
      await act(async () => openUrl(path));
      expect(stack()).toEqual(before);
      expect(screen.getByDisplayValue('mul_typed')).toBeOnTheScreen();
      expect(errors).not.toHaveBeenCalled();
    },
  );

  test('before the first sign-in keeps the pages open that lead to it', async () => {
    await remembered();
    await openAt('/');
    await screen.findByRole('heading', { name: 'Self-hosted' });
    const before = stack();
    expect(routes()).toEqual(['Setup', 'SelfHosted', 'SignIn']);
    await act(async () => openUrl('/'));
    expect(stack()).toEqual(before);
  });

  test('returns to the places under a screen that a link opened first', async () => {
    await signedInWithWorkspace();
    await openAt('/about');
    await screen.findByRole('heading', { name: 'About this app' });
    await act(async () => openUrl('/'));
    expect(routes()).toEqual(['Places:Chats']);
    const before = stack();
    await act(async () => openUrl('/nowhere'));
    expect(stack()).toEqual(before);
  });
});

// A release build registers no development screen, so neither a link nor a tap reaches one (adr-017 decision 6).
describe('a link to a development screen in a release build', () => {
  const dev = ['/dev/catalogue'];

  test.each(dev)('to %s opens the places', async (path) => {
    vi.stubGlobal('__DEV__', false);
    await openAt(path);
    await screen.findByRole('heading', { name: 'Connect to Multica' });
    expect(routes()).toEqual(['Places:Chats']);
  });

  test.each(dev)('to %s with the app open leaves the person where they are', async (path) => {
    vi.stubGlobal('__DEV__', false);
    await openAt('/');
    await screen.findByRole('heading', { name: 'Connect to Multica' });
    await act(async () => navigation.navigate('SelfHosted'));
    await act(async () => openUrl(path));
    expect(routes()).toEqual(['Places:Chats', 'SelfHosted']);
  });

  test('About offers no catalogue', async () => {
    vi.stubGlobal('__DEV__', false);
    await openAt('/about');
    await screen.findByRole('heading', { name: 'About this app' });
    expect(screen.queryByRole('button', { name: /Design system catalogue/ })).toBeNull();
  });
});

// The release build android-loop makes with EXPO_PUBLIC_CATALOGUE=1 opens the catalogue, and only that value does.
describe('the device-test build', () => {
  const release = (flag: string) => {
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_CATALOGUE', flag);
  };

  test('opens the catalogue by its link', async () => {
    release('1');
    await openAt('/dev/catalogue');
    expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Catalogue');
  });

  test("opens the catalogue from About's row", async () => {
    release('1');
    await openAt('/about');
    await userEvent.press(await screen.findByRole('button', { name: /Design system catalogue/ }));
    expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeOnTheScreen();
  });

  test('with any other value opens the places', async () => {
    release('false');
    await openAt('/dev/catalogue');
    await screen.findByRole('heading', { name: 'Connect to Multica' });
    expect(routes()).toEqual(['Places:Chats']);
  });
});
