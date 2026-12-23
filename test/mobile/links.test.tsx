import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { appClientLayer, transportFailure } from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { navigation, openUrl, renderApp } from './render-app';
import { remembered, signedIn } from './signed-in';

// Every request fails, so a screen shows its own state and nothing leaves the test.
const offline = appClientLayer(transportFailure);
const withOffline = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={offline}>{children}</ClientServicesContext.Provider>
);

const openAt = (initialUrl: string) => renderApp({ initialUrl, wrapper: withOffline });

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const routes = () => navigation.getRootState()?.routes.map((route) => route.name);

// Each selectrica:// path opens its screen under its title (adr-017 decision 3).
describe('a selectrica:// link', () => {
  test.each([
    ['/', 'Home', 'Selectrica'],
    ['/setup/self-hosted', 'SelfHosted', 'Self-hosted'],
    ['/sign-in', 'SignIn', 'Sign in'],
    ['/about', 'About', 'About'],
    ['/dev/server', 'ServerCheck', 'Server check'],
    ['/dev/catalogue', 'Catalogue', 'Catalogue'],
  ])('to %s opens %s', async (path, route, title) => {
    await openAt(path);
    expect(await screen.findByRole('heading', { name: title })).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe(route);
  });

  test('to a path that matches no screen opens home', async () => {
    await openAt('/nowhere/at-all');
    expect(await screen.findByRole('heading', { name: 'Selectrica' })).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
  });

  test('to a screen leaves nothing under it, as before', async () => {
    await openAt('/about');
    await screen.findByRole('heading', { name: 'About' });
    expect(navigation.canGoBack()).toBe(false);
    await act(async () => navigation.navigate('ServerCheck'));
    expect(await screen.findByRole('heading', { name: 'Server check' })).toBeOnTheScreen();
    await act(async () => navigation.goBack());
    expect(await screen.findByRole('heading', { name: 'About' })).toBeOnTheScreen();
  });
});

// A link that arrives while the app is open lands on one screen, never a second home over the one left.
describe('a selectrica:// link to the app already open', () => {
  const onSignIn = async () => {
    await openAt('/');
    await screen.findByRole('heading', { name: 'Selectrica' });
    await act(async () => navigation.navigate('SignIn'));
    await screen.findByRole('heading', { name: 'Sign in' });
  };
  test.each(['/nowhere', '/', ''])('to %j returns to the home already open', async (path) => {
    await onSignIn();
    const home = navigation.getRootState()?.routes[0]?.key;
    await act(async () => openUrl(path));
    expect(routes()).toEqual(['Home']);
    // The same home, with what the person typed, not a new one in its place.
    expect(navigation.getRootState()?.routes[0]?.key).toBe(home);
  });

  test('to a screen opens it over the one the person is on', async () => {
    await onSignIn();
    await act(async () => openUrl('/about'));
    expect(routes()).toEqual(['Home', 'SignIn', 'About']);
    await act(async () => navigation.goBack());
    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
  });
});

// Once connected, a start leaves no home in the stack: the link returns to the screen that took its place.
describe('a link to home with the start already handed over', () => {
  const home = ['/', '', '/nowhere'];
  const stack = () => navigation.getRootState()?.routes.map(({ name, key }) => ({ name, key }));
  /** React Navigation reports an action no navigator handled as an error, in development only. */
  const unhandled = () => vi.spyOn(console, 'error');

  test.each(home)('to %j keeps the one workspace screen', async (path) => {
    await signedIn();
    const errors = unhandled();
    await openAt('/');
    await screen.findByRole('heading', { name: 'Agents' });
    const before = stack();
    expect(routes()).toEqual(['Workspace']);
    await act(async () => openUrl(path));
    expect(stack()).toEqual(before);
    expect(errors).not.toHaveBeenCalled();
  });

  test.each(home)(
    'to %j closes the screens over the workspace, and again changes nothing',
    async (path) => {
      await signedIn();
      const errors = unhandled();
      await openAt('/');
      await screen.findByRole('heading', { name: 'Agents' });
      const before = stack();
      await userEvent.press(await screen.findByRole('button', { name: /^Account/ }));
      await screen.findByRole('heading', { name: 'Account' });
      await act(async () => navigation.navigate('About'));
      expect(routes()).toEqual(['Workspace', 'Account', 'About']);
      await act(async () => openUrl(path));
      expect(stack()).toEqual(before);
      await act(async () => openUrl(path));
      expect(stack()).toEqual(before);
      expect(screen.getByRole('heading', { name: 'Agents' })).toBeOnTheScreen();
      expect(errors).not.toHaveBeenCalled();
    },
  );

  test.each(home)(
    'to %j, signed out with the server kept, stays on the one sign-in',
    async (path) => {
      await remembered();
      // A sign-in that ended leaves the first connection recorded, so the start opens sign-in, not setup.
      await AsyncStorage.setItem('first-connection', JSON.stringify({ version: 1, value: true }));
      const errors = unhandled();
      await openAt('/');
      await screen.findByRole('button', { name: 'Choose another server' });
      // What the sign-in was opened with, such as the notice that a sign-out ended, stays too.
      await act(async () => navigation.setParams({ signedOut: true }));
      await userEvent.press(screen.getByRole('radio', { name: 'Access token' }));
      await userEvent.type(screen.getByLabelText('Personal access token'), 'mul_typed');
      const before = stack();
      expect(routes()).toEqual(['SignIn']);
      await act(async () => openUrl(path));
      expect(stack()).toEqual(before);
      expect(screen.getByDisplayValue('mul_typed')).toBeOnTheScreen();
      expect(navigation.getCurrentRoute()?.params).toEqual({ signedOut: true });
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

  test('opens the workspace over a screen that a link opened first', async () => {
    await signedIn();
    await openAt('/about');
    await screen.findByRole('heading', { name: 'About' });
    await act(async () => openUrl('/'));
    expect(routes()).toEqual(['About', 'Workspace']);
    const before = stack();
    await act(async () => openUrl('/nowhere'));
    expect(stack()).toEqual(before);
  });
});

// A release build registers no development screen, so neither a link nor a tap reaches one (adr-017 decision 6).
describe('a link to a development screen in a release build', () => {
  const dev = ['/dev/server', '/dev/catalogue'];

  test.each(dev)('to %s opens home', async (path) => {
    vi.stubGlobal('__DEV__', false);
    await openAt(path);
    await screen.findByRole('heading', { name: 'Selectrica' });
    expect(routes()).toEqual(['Home']);
  });

  test.each(dev)('to %s with the app open leaves the person where they are', async (path) => {
    vi.stubGlobal('__DEV__', false);
    await openAt('/');
    await screen.findByRole('heading', { name: 'Selectrica' });
    await act(async () => navigation.navigate('SignIn'));
    await act(async () => openUrl(path));
    expect(routes()).toEqual(['Home', 'SignIn']);
  });

  test('About offers no catalogue', async () => {
    vi.stubGlobal('__DEV__', false);
    await openAt('/about');
    await screen.findByRole('heading', { name: 'About' });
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

  test('with any other value opens home', async () => {
    release('false');
    await openAt('/dev/catalogue');
    await screen.findByRole('heading', { name: 'Selectrica' });
    expect(routes()).toEqual(['Home']);
  });
});
