/** @module-tag integration */
import { act, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { json } from '../../src/client/test-transport';
import { offlineDelay } from '../../src/services/connection-status';
import { controlledPhone } from './controlled-phone';
import { aboutTexts, menuLine, openFromMenu, press, routes, textsInFront } from './helpers';
import { navigation } from './render-app';
import { signedIn, testAccount } from './signed-in';

// The version of the build, which the test environment has none of.
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.2.3' } } }));

// Settings over a controlled phone. What signing out does is in sign-in.test.tsx and hand-over.test.tsx.

const workspaces = '/api/workspaces';
const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
/** What each control on the screen in front says, in order. */
const buttons = () =>
  screen.getAllByRole('button').map(({ props }) => props.accessibilityLabel as string);
const _settingsButton = () => buttons().find((name) => name.startsWith('Settings'));
const accountRow = `Account, ${testAccount.name}, ${testAccount.email}`;
const connectionRow = (word: string) => `Connection, multica.test, ${word}`;
const appearanceRow = 'Appearance, System · Selectric';
const aboutRow = 'About this app, Version 1.2.3';
/** What the row of a group draws. Its name is built apart from its lines, so a line can go and the name still tell it. */
const drawnIn = (group: 'Account' | 'Connection') =>
  within(screen.getByRole('button', { name: new RegExp(`^${group}, `) }));
const back = () => act(async () => navigation.goBack());

const goOffline = async () => {
  await phone.disconnect();
  await phone.network('none');
  await phone.pass(offlineDelay);
};
const home = async () => {
  await phone.start();
  await phone.pass('1 second');
};

/** Opens every row of Settings and comes back, with "Sign out" on Account. */
const opensEveryRow = async (account: string, connection: string) => {
  for (const [row, route] of [
    [account, 'Account'],
    [connection, 'Connection'],
    [appearanceRow, 'Appearance'],
    [aboutRow, 'About'],
  ] as const) {
    await press(row);
    expect(routes()).toEqual(['Places:Chats', 'Settings', route]);
    if (route === 'Account') expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
    // The connection bar may be there too, so its words are left out.
    if (route === 'About') {
      const texts = textsInFront();
      expect(texts.filter((text) => aboutTexts('1.2.3').includes(text))).toEqual(
        aboutTexts('1.2.3'),
      );
      expect(texts.join('\n')).not.toMatch(/selectrica/i);
    }
    await back();
    expect(routes()).toEqual(['Places:Chats', 'Settings']);
  }
};

beforeEach(async () => {
  await signedIn();
  phone.answer(workspaces, () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () => json(200, []));
  phone.answer('/api/runtimes', () => json(200, []));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await phone.reset();
});

describe('Settings, opened from the full menu', () => {
  test('is four rows, each one tap from its screen and back', async () => {
    await home();
    await openFromMenu('Settings, Connected');

    expect(buttons()).toEqual([accountRow, connectionRow('connected'), appearanceRow, aboutRow]);
    await opensEveryRow(accountRow, connectionRow('connected'));
  });

  test('says the same word as the full menu, which follows a drop and a return without a tap', async () => {
    //* Given
    await home();

    //* When the network goes with a place open
    await goOffline();

    //* Then
    expect(await menuLine(/^Settings/)).toBe('Settings, Phone offline');
    await openFromMenu(/^Settings/);
    expect(screen.getByRole('button', { name: connectionRow('phone offline') })).toBeOnTheScreen();
    expect(drawnIn('Connection').getByText('Phone offline')).toBeOnTheScreen();
    await opensEveryRow(accountRow, connectionRow('phone offline'));

    //* When it returns with Settings open
    phone.reconnect();
    await phone.network('wifi');
    await phone.pass('30 seconds');

    //* Then
    expect(buttons()).toContain(connectionRow('connected'));
    expect(drawnIn('Connection').getByText('Connected')).toBeOnTheScreen();
    await back();
    expect(await menuLine(/^Settings/)).toBe('Settings, Connected');
  });

  test('opens from what the phone holds when the app starts offline', async () => {
    await home();
    await goOffline();
    await phone.restart();
    await phone.pass('10 seconds');

    await openFromMenu(/^Settings/);
    const connection = buttons().find((name) => name.startsWith('Connection, ')) ?? '';
    await opensEveryRow(accountRow, connection);
  });

  test('names the person of a sign-in that ended, and still leads to signing out', async () => {
    //* Given
    phone.answer(workspaces, () => json(401, { error: 'invalid token' }));
    await home();
    // The prompt to sign in again opens over Team.
    await back();

    //* When
    await press('Settings, Signed out');

    //* Then
    expect(drawnIn('Account').getByText('Signed out')).toBeOnTheScreen();
    expect(drawnIn('Connection').getByText('Signed out')).toBeOnTheScreen();
    await opensEveryRow(`${accountRow}, signed out`, connectionRow('signed out'));

    //* When the phone goes offline too
    await goOffline();

    //* Then
    expect(buttons()).toEqual(
      expect.arrayContaining([`${accountRow}, signed out`, connectionRow('phone offline')]),
    );
    expect(drawnIn('Account').getByText('Signed out')).toBeOnTheScreen();
    expect(drawnIn('Connection').getByText('Phone offline')).toBeOnTheScreen();
  });
});

test('the page that says there is no workspace leads to Settings too', async () => {
  phone.answer(workspaces, () => json(200, []));
  await home();
  await press('Settings, Connected');
  expect(routes()).toEqual(['Places:Chats', 'Settings']);
});

/** How many drawings a control holds: its leading icon, a state's mark and the chevron. */
const drawings = (name: string) =>
  screen.getByRole('button', { name }).queryAll(({ type }) => /svg/i.test(type)).length;

test.each([
  ['a phone 320 wide', { width: 320, fontScale: 1 }, 1],
  ['the largest text', { width: 412, fontScale: 2 }, 1],
  ['any other phone', { width: 412, fontScale: 1 }, 2],
])('on %s a row draws its leading icon only with room for it', async (_, size, drawn) => {
  vi.spyOn(Dimensions, 'get').mockReturnValue({ height: 800, scale: 2, ...size });
  await home();
  await openFromMenu(/^Settings/);

  expect(drawings(aboutRow)).toBe(drawn);
  expect(screen.getByText('Version 1.2.3')).toBeOnTheScreen();
});
