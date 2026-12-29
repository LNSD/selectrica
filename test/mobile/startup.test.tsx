/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanup, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Effect } from 'effect';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { type Answer, appClientLayer, json } from '../../src/client/test-transport';
import { closePromptWithBack, press, record } from './helpers';
import { closeApp, renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { leftSignedOut, signedIn, testAccount } from './signed-in';

// A server that never answers unless a test says otherwise: nothing a start shows may wait for it.
const silent: Answer = () => Effect.never;
let answer = silent;
const services = appClientLayer((request) => answer(request));

const open = (initialUrl = '/') => renderApp({ initialUrl, client: services });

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
    // The server's record fails at the start and at the first try again.
    const getItem = vi.mocked(AsyncStorage.getItem);
    const read = getItem.getMockImplementation();
    let failures = 2;
    getItem.mockImplementation(async (key) => {
      if (key === 'environments' && failures-- > 0) throw new Error('storage unavailable');
      return (await read?.(key)) ?? null;
    });
    onTestFinished(() => void (read && getItem.mockImplementation(read)));
    await open('/account');
    expect(await screen.findByText("Couldn't open what's saved on this phone")).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Start over' })).not.toBeOnTheScreen();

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
      expect(
        screen.getByText(/Only if the latest version still shows this, start over/),
      ).toBeOnTheScreen();
      expect(screen.getByText(/token keeps working until you withdraw it/)).toBeOnTheScreen();
      expect(screen.queryByText(/damaged|corrupt/i)).not.toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
      await cleanup();
    }

    expect(await AsyncStorage.getAllKeys()).toEqual(keys);
    expect(secureStore.get('secret.e0.s0')).toBe('mul_test');
  });

  test('opens Welcome at once while the withdrawal of an earlier sign-out is stalled', async () => {
    await signedIn({ url: 'https://multica.test' });
    await AsyncStorage.setItem('environment/e0/sign-out', record({ account: testAccount.id }));

    await open();

    expect(await screen.findByText('Signing out…')).toBeOnTheScreen();
    // A server chosen now would be taken for the one still being removed.
    expect(screen.getByRole('button', { name: /^Multica Cloud/ })).toBeDisabled();
  });
});

/** Everything in app storage and the protected store. */
const phoneHolds = async () => ({
  stored: await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()),
  secrets: [...secureStore],
});

/** Opens the app on a signed-in phone whose saved server cannot be read, and asks to start over. */
const askToStartOver = async () => {
  await signedIn();
  await AsyncStorage.setItem('environments', '{"version":99}');
  await open();
  await press('Start over');
  await screen.findByRole('heading', { name: 'Start over?' });
};

/** Presses "Start over" on the open prompt, which is over a screen with a button of that name too. */
const confirmStartOver = async () => {
  const [last] = screen.getAllByRole('button', { name: 'Start over' }).slice(-1);
  await userEvent.press(last);
};

describe('starting over from a saved server that cannot be read', () => {
  test('is confirmed knowing what goes, that an update comes first and that a token stays valid', async () => {
    //* When
    await askToStartOver();

    //* Then
    expect(
      screen.getByText(/Update the app first: .* may bring everything back/),
    ).toBeOnTheScreen();
    expect(screen.getByText(/cannot be undone/)).toBeOnTheScreen();
    expect(
      screen.getByText(/removes your server, your sign-in and the data saved for reading offline/),
    ).toBeOnTheScreen();
    expect(screen.getByText(/keeps working on the server until you withdraw it/)).toBeOnTheScreen();
  });

  test.each([
    { way: 'Cancel', leave: () => press('Cancel') },
    { way: 'Back', leave: closePromptWithBack },
  ])('changes nothing when left with $way', async ({ leave }) => {
    //* Given
    await askToStartOver();
    const before = await phoneHolds();

    //* When
    await leave();

    //* Then
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Start over?' })).not.toBeOnTheScreen(),
    );
    expect(screen.getByText("Couldn't read your saved server")).toBeOnTheScreen();
    expect(await phoneHolds()).toEqual(before);
  });

  test('opens setup on an emptied phone, and the server added next is there after a restart', async () => {
    //* Given
    await askToStartOver();

    //* When
    await confirmStartOver();

    //* Then
    const cloud = await screen.findByRole('button', { name: 'Multica Cloud, multica.ai' });
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
    expect([...secureStore]).toEqual([['secret-ids', '[]']]);

    answer = (request) => json(200, new URL(request.url).pathname === '/api/me' ? testAccount : []);
    await userEvent.press(cloud);
    await userEvent.press(await screen.findByRole('radio', { name: 'Access token' }));
    await userEvent.type(await screen.findByLabelText('Personal access token'), 'mul_new');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    await closeApp();
    await open('/account');
    expect(await screen.findByText(testAccount.email)).toBeOnTheScreen();
  });

  test('takes no second tap while it still removes', async () => {
    //* Given
    await askToStartOver();
    const removal = Promise.withResolvers<void>();
    removeItem.mockImplementationOnce(async (key) => {
      await removal.promise;
      await remove?.(key);
    });

    //* When
    await confirmStartOver();

    //* Then
    await press('Starting over');
    expect(screen.queryByRole('heading', { name: 'Start over?' })).not.toBeOnTheScreen();
    removal.resolve();
    expect(await screen.findByText('Self-hosted')).toBeOnTheScreen();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  test('can be asked for again at once after it failed', async () => {
    //* Given
    await askToStartOver();
    removeItem.mockRejectedValueOnce(new Error('storage busy'));
    await confirmStartOver();
    await screen.findByText("Couldn't finish starting over");

    //* When
    await press('Start over');
    await screen.findByRole('heading', { name: 'Start over?' });
    await confirmStartOver();

    //* Then
    expect(await screen.findByText('Self-hosted')).toBeOnTheScreen();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  test('says when it could not finish, also after a restart, and finishes when asked again', async () => {
    //* Given
    await askToStartOver();
    removeItem.mockRejectedValue(new Error('storage busy'));

    //* When
    await confirmStartOver();

    //* Then
    expect(await screen.findByText("Couldn't finish starting over")).toBeOnTheScreen();
    expect(await screen.findByText(/an update cannot bring it back/)).toBeOnTheScreen();
    await closeApp();
    await open();
    expect(await screen.findByText(/You started over, and that did not finish/)).toBeOnTheScreen();
    expect(screen.queryByText(/are still on this phone/)).not.toBeOnTheScreen();
    allowRemovals();
    await press('Start over');
    await screen.findByRole('heading', { name: 'Start over?' });
    expect(screen.queryByText(/may bring everything back/)).not.toBeOnTheScreen();
    await confirmStartOver();
    expect(await screen.findByText('Self-hosted')).toBeOnTheScreen();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });
});

describe('a change of server whose cleanup fails', () => {
  test('opens the new server, with no failure, and so does every restart', async () => {
    await leftSignedOut();
    await AsyncStorage.setItem('environment/e0/sign-in/draft', record({ email: 'old@x.test' }));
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
    await open('/connection');
    expect(await screen.findByText('https://api.multica.ai')).toBeOnTheScreen();

    await cleanup();
    allowRemovals();
    await open('/connection');
    expect(await screen.findByText('https://api.multica.ai')).toBeOnTheScreen();
    const left = (await AsyncStorage.getAllKeys()).filter((key) =>
      key.startsWith('environment/e0/'),
    );
    expect(left).toEqual([]);
  });
});
