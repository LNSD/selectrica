/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen } from '@testing-library/react-native';
import { Effect } from 'effect';
import * as SplashScreen from 'expo-splash-screen';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noAgents } from '../../src/app/agents/messages';
import { type Answer, appClientLayer, json } from '../../src/client/test-transport';
import { record } from './helpers';
import { navigation, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

// When a start takes the launch screen away, and what is drawn by then. That Android draws nothing else in between is
// the device's to show.

vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: vi.fn(), hide: vi.fn() }));
const hide = vi.mocked(SplashScreen.hide);
// Read here: the app asks as it is imported, and the clean-up after a test forgets the call.
const askedToStay = vi.mocked(SplashScreen.preventAutoHideAsync).mock.calls.length;

// Each read of the phone takes about three frames. Read at once, nothing would be left for the launch screen to cover.
const getItem = vi.mocked(AsyncStorage.getItem);
const stored = getItem.getMockImplementation();
const readSlowly = async (key: string) => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return (await stored?.(key)) ?? null;
};

// The server never answers: a start that waited for it would keep the launch screen.
const silent: Answer = () => Effect.never;
let answer = silent;
const services = appClientLayer((request) => answer(request));
const open = (initialUrl: string | Promise<string> = '/', routes = {}) =>
  renderApp({ initialUrl, routes, client: services });

const Failing = () => {
  throw new TypeError('synthetic');
};

/** Lets every read of the phone and every frame that is due pass. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(5000));

const agentsKey = `environment/e0/account/${testAccount.id}/workspace/w1/agents`;

/** Keeps a workspace and its agents on the phone, as an earlier run did. */
const keptCopy = async () => {
  await signedIn();
  await AsyncStorage.setItem(
    `environment/e0/account/${testAccount.id}/workspaces`,
    record({
      workspaces: [{ id: 'w1', name: 'Kept workspace', slug: 'kept' }],
      unreadable: 0,
      loadedAt: 0,
    }),
  );
  await AsyncStorage.setItem(agentsKey, record({ agents: [], unreadable: 0, loadedAt: 0 }));
};

/** What `read` returned when the launch screen went. */
const atHide = <A,>(read: () => A) => {
  let seen: A | undefined;
  hide.mockImplementation(() => {
    seen = read();
  });
  return () => seen;
};

/** What was on screen, of `texts`, when the launch screen went. */
const shownAtHide = (...texts: ReadonlyArray<string>) =>
  atHide(() => texts.filter((text) => screen.queryAllByText(text).length > 0));

beforeEach(() => {
  hide.mockReset();
  getItem.mockImplementation(readSlowly);
});

afterEach(async () => {
  await cleanup();
  answer = silent;
  vi.restoreAllMocks();
  if (stored !== undefined) getItem.mockImplementation(stored);
  await AsyncStorage.clear();
});

describe('the launch screen', () => {
  test('is told to stay before anything renders', () => {
    expect(askedToStay).toBe(1);
  });

  test('gives way to the kept workspace and its team, before the server answers', async () => {
    //* Given
    await keptCopy();
    const shown = shownAtHide('Kept workspace', 'Team');

    //* When
    await open('/workspace/team');
    await settle();

    //* Then
    expect(shown()).toEqual(['Kept workspace', 'Team']);
    expect(hide).toHaveBeenCalledTimes(1);
    // The state of the agents needs the other copies too, whose reads may end a frame later.
    expect(screen.getByRole('button', { name: `Agents, ${noAgents.title}` })).toBeOnTheScreen();
  });

  test("stays while the phone's copy of the agents is still being read", async () => {
    //* Given
    await keptCopy();
    const read = Promise.withResolvers<void>();
    getItem.mockImplementation(async (key) => {
      if (key === agentsKey) await read.promise;
      return readSlowly(key);
    });

    //* When
    await open('/workspace/team');
    await settle();

    //* Then
    expect(screen.getByText('Kept workspace')).toBeOnTheScreen();
    expect(hide).not.toHaveBeenCalled();
    read.resolve();
    await settle();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  test("does not wait for the phone's copy of the runtimes", async () => {
    //* Given
    await keptCopy();
    getItem.mockImplementation((key) =>
      key.endsWith('/runtimes') ? new Promise(() => {}) : readSlowly(key),
    );
    const shown = shownAtHide('Kept workspace', noAgents.title, 'Team');

    //* When
    await open('/workspace/team');
    await settle();

    //* Then
    expect(shown()).toEqual(['Kept workspace', 'Team']);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  test('gives way to welcome on a fresh install', async () => {
    //* Given
    const shown = shownAtHide('Self-hosted');

    //* When
    await open();
    await settle();

    //* Then
    expect(shown()).toEqual(['Self-hosted']);
  });

  test('gives way to the sign-in left unfinished, put in place without the animation that its Back has', async () => {
    //* Given
    const seen = atHide(() => ({
      title: screen.queryByText('Sign in to https://multica.test') !== null,
      email: screen.queryByLabelText('Email') !== null,
      options: navigation.getCurrentOptions(),
    }));
    await AsyncStorage.setItem(
      'environments',
      record({ active: { key: 'e0', url: 'https://multica.test' }, pending: null, retiring: [] }),
    );

    //* When
    await open();
    await settle();

    //* Then
    expect(seen()).toMatchObject({ title: true, email: true, options: { animation: 'none' } });
    expect(navigation.getCurrentOptions()).toMatchObject({ animation: 'default' });
  });

  test('gives way to the failure of a start whose saved server cannot be read', async () => {
    //* Given
    await AsyncStorage.setItem('environments', '{"version":99}');
    const shown = shownAtHide("Couldn't read your saved server");

    //* When
    await open();
    await settle();

    //* Then
    expect(shown()).toEqual(["Couldn't read your saved server"]);
  });

  test('gives way to the message of a screen that throws while rendering', async () => {
    //* Given
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const shown = shownAtHide("Couldn't show this screen");

    //* When
    await open('/fixtures/failing', { 'fixtures/failing': Failing });
    await settle();

    //* Then
    expect(shown()).toEqual(["Couldn't show this screen"]);
  });

  test.each(['/sign-in', '/workspace/switch'])(
    'gives way to welcome for a link to %s with no server chosen',
    async (path) => {
      //* Given
      const shown = shownAtHide('Self-hosted');

      //* When
      await open(path);
      await settle();

      //* Then
      expect(shown()).toEqual(['Self-hosted']);
      expect(hide).toHaveBeenCalledTimes(1);
    },
  );

  test('gives way to the saved list for a link to the picker', async () => {
    //* Given
    await keptCopy();
    const shown = shownAtHide('Kept workspace');

    //* When
    await open('/workspace/switch');
    await settle();

    //* Then
    expect(shown()).toEqual(['Kept workspace']);
  });

  test('gives way to the line that a first list loads, never waiting for the server', async () => {
    //* Given
    await signedIn();

    //* When
    await open('/workspace/switch');
    await settle();

    //* Then
    expect(screen.getByText('Loading your workspaces…')).toBeOnTheScreen();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  test('gives way to the sign-in prompt when the server refuses a start before any screen is up', async () => {
    //* Given
    await keptCopy();
    answer = () => json(401, { error: 'invalid token' });
    const link = Promise.withResolvers<string>();
    await open(link.promise);
    await settle();
    expect(hide).not.toHaveBeenCalled();

    //* When
    await act(async () => link.resolve('/'));
    await settle();

    //* Then
    expect(screen.getByRole('heading', { name: 'Sign in again' })).toBeOnTheScreen();
    expect(hide).toHaveBeenCalledTimes(1);
  });
});
