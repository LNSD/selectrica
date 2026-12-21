import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { appClientLayer, transportFailure } from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { navigation, openUrl, renderApp } from './render-app';

// Every request fails, so a screen shows its own state and nothing leaves the test.
const offline = appClientLayer(transportFailure);
const withOffline = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={offline}>{children}</ClientServicesContext.Provider>
);

const openAt = (initialUrl: string) => renderApp({ initialUrl, wrapper: withOffline });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const routes = () => navigation.getRootState()?.routes.map((route) => route.name);

// Each selectrica:// path opens its screen under its title (adr-017 decision 3).
describe('a selectrica:// link', () => {
  test.each([
    ['/', 'Home', 'Selectrica'],
    ['/sign-in', 'SignIn', 'Sign in'],
    ['/about', 'About', 'About'],
    ['/dev/server', 'ServerCheck', 'Server check'],
    ['/dev/workspaces', 'Workspaces', 'Workspaces'],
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

// A release build registers no development screen, so neither a link nor a tap reaches one (adr-017 decision 6).
describe('a link to a development screen in a release build', () => {
  const dev = ['/dev/server', '/dev/workspaces', '/dev/catalogue'];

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
