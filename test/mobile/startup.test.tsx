import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanup, screen, userEvent } from '@testing-library/react-native';
import { Effect } from 'effect';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { type Answer, appClientLayer, json } from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { signedIn, testAccount } from './signed-in';

// A server that never answers unless a test says otherwise: nothing a start shows may wait for it.
const silent: Answer = () => Effect.never;
let answer = silent;
const services = appClientLayer((request) => answer(request));

const withSilentServer = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={services}>{children}</ClientServicesContext.Provider>
);

const open = (initialUrl = '/') => renderApp({ initialUrl, wrapper: withSilentServer });

// The stand-in for app storage is a mock already, so its own behaviour is put back by hand.
const removeItem = vi.mocked(AsyncStorage.removeItem);
const remove = removeItem.getMockImplementation();
const allowRemovals = () => {
  if (remove !== undefined) removeItem.mockImplementation(remove);
};

afterEach(async () => {
  allowRemovals();
  answer = silent;
  await cleanup();
  await AsyncStorage.clear();
});

describe('a start', () => {
  test('whose storage cannot be read says so, and opens the app on Try again', async () => {
    await signedIn();
    // The server's record is the first read of a start: it fails at the start and at the first try again.
    vi.spyOn(AsyncStorage, 'getItem')
      .mockRejectedValueOnce(new Error('storage unavailable'))
      .mockRejectedValueOnce(new Error('storage unavailable'));
    await open('/account');
    expect(await screen.findByText("Couldn't open what's saved on this phone")).toBeOnTheScreen();

    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText("Couldn't open what's saved on this phone")).toBeOnTheScreen();

    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(testAccount.email)).toBeOnTheScreen();
  });

  test('whose saved server this version cannot read says so, and removes nothing', async () => {
    await signedIn();
    await AsyncStorage.setItem('environments', '{"version":99}');
    const keys = await AsyncStorage.getAllKeys();

    for (const link of ['/', '/setup']) {
      await open(link);
      expect(await screen.findByText("Couldn't read your saved server")).toBeOnTheScreen();
      expect(
        screen.getByText(/are still on this phone\. Update the app to the latest version/),
      ).toBeOnTheScreen();
      expect(screen.getByText(/clear the app's data .* and set up again/)).toBeOnTheScreen();
      expect(screen.getByText(/token keeps working until you withdraw it/)).toBeOnTheScreen();
      expect(screen.queryByRole('button')).not.toBeOnTheScreen();
      await cleanup();
    }

    expect(await AsyncStorage.getAllKeys()).toEqual(keys);
    expect(secureStore.get('secret.e0.s0')).toBe('mul_test');
  });

  test('opens sign-in at once while the withdrawal of an earlier sign-out is stalled', async () => {
    await signedIn({ url: 'https://multica.test' });
    await AsyncStorage.setItem(
      'environment/e0/sign-out',
      JSON.stringify({ version: 1, value: { account: testAccount.id } }),
    );

    await open();

    expect(await screen.findByText('Sign in to https://multica.test')).toBeOnTheScreen();
  });
});

describe('a change of server whose cleanup fails', () => {
  test('opens the new server, with no failure, and so does every restart', async () => {
    await signedIn();
    answer = (request) => json(200, new URL(request.url).pathname === '/api/me' ? testAccount : []);
    await open('/setup');
    const cloud = await screen.findByRole('button', { name: 'Multica Cloud, multica.ai' });
    removeItem.mockRejectedValue(new Error('storage busy'));

    await userEvent.press(cloud);

    expect(await screen.findByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    await userEvent.press(screen.getByRole('radio', { name: 'Access token' }));
    await userEvent.type(await screen.findByLabelText('Personal access token'), 'mul_new');
    await userEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(screen.queryByText('This phone could not save your sign-in.')).not.toBeOnTheScreen();

    // Removals are still refused: the start leaves the old data for later and opens all the same.
    await cleanup();
    await open('/account');
    expect(await screen.findByText('https://api.multica.ai')).toBeOnTheScreen();

    await cleanup();
    allowRemovals();
    await open('/account');
    expect(await screen.findByText('https://api.multica.ai')).toBeOnTheScreen();
    const left = (await AsyncStorage.getAllKeys()).filter((key) =>
      key.startsWith('environment/e0/'),
    );
    expect(left).toEqual([]);
  });
});
