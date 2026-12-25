/** @module-tag integration */
import { act, screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { json } from '../../src/client/test-transport';
import { offlineDelay } from '../../src/services/connection-status';
import { controlledPhone } from './controlled-phone';
import { press } from './helpers';
import { navigation } from './render-app';
import { signedIn, testAccount } from './signed-in';

// The version of the build, which the test environment has none of.
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.2.3' } } }));

// Settings and About over a controlled phone. What signing out does from here is in sign-in.test.tsx and
// hand-over.test.tsx. The renderer lays nothing out, so what stacks at a large text size is a device check.

const workspaces = '/api/workspaces';
const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
/** What each control on the screen in front says, in order. */
const buttons = () =>
  screen.getAllByRole('button').map(({ props }) => props.accessibilityLabel as string);
/** What Home's way to Settings says. */
const onHome = () => buttons().find((name) => name.startsWith('Settings, '));
const card = (word: string) => `Connection, ${testAccount.name}, multica.test, ${word}`;
const back = () => act(async () => navigation.goBack());

beforeEach(async () => {
  await signedIn();
  phone.answer(workspaces, () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () => json(200, []));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await phone.reset();
});

/** Home with its lists loaded. */
const home = async () => {
  await phone.start();
  await phone.pass('1 second');
};

describe('the connection on Home and on Settings', () => {
  test('is told in the same word, which follows a drop and a return without a tap', async () => {
    //* Given
    await home();
    expect(buttons().at(-1)).toBe('Settings, Connected');

    //* When the network goes with Home open
    await phone.disconnect();
    await phone.network('none');
    await phone.pass(offlineDelay);
    expect(onHome()).toBe('Settings, Phone offline');
    await press(/^Settings/);

    //* Then
    expect(buttons()[0]).toBe(card('phone offline'));

    //* When it returns with Settings open
    phone.reconnect();
    await phone.network('wifi');
    await phone.pass('30 seconds');

    //* Then
    expect(buttons()[0]).toBe(card('connected'));
    await back();
    expect(buttons().at(-1)).toBe('Settings, Connected');
  });

  test('is "Signed out" once the sign-in ends, still naming the person', async () => {
    //* Given
    phone.answer(workspaces, () => json(401, { error: 'invalid token' }));
    await home();
    // The prompt to sign in again opens over Home.
    await back();

    //* When
    expect(onHome()).toBe('Settings, Signed out');
    await press(/^Settings/);

    //* Then
    expect(buttons()[0]).toBe(card('signed out'));
    expect(screen.getByText(testAccount.email)).toBeOnTheScreen();
  });

  test('is one tap from the Connection screen, and Back returns', async () => {
    await home();
    await press(/^Settings/);
    await press(card('connected'));
    expect(routes()).toEqual(['Home', 'Settings', 'Connection']);
    await back();
    expect(routes()).toEqual(['Home', 'Settings']);
  });
});

describe('About this app', () => {
  test('opens from Settings with the version its row shows, and Back returns there', async () => {
    //* Given
    await home();
    await press(/^Settings/);

    //* When
    await press('About this app, Version 1.2.3');

    //* Then
    expect(await screen.findByRole('heading', { name: 'About this app' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Version, 1.2.3')).toBeOnTheScreen();
    await back();
    expect(routes()).toEqual(['Home', 'Settings']);
  });

  test('opens the releases of this app outside it', async () => {
    const opened = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await phone.start('/about');
    await userEvent.press(
      screen.getByRole('link', { name: 'Releases of this app, opens outside the app' }),
    );
    expect(opened.mock.calls).toEqual([['https://github.com/LNSD/selectrica/releases']]);
  });
});

test.each(['/', '/workspace', '/settings', '/about'])(
  '%s never shows the project’s codename',
  async (path) => {
    await phone.start(path);
    await phone.pass('1 second');
    expect(screen.queryByText(/selectrica/i)).not.toBeOnTheScreen();
  },
);
