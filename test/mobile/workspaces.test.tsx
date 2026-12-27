/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { failureMessage, unreadableItemText } from '../../src/app/request-state/messages';
import { unreadableWorkspaces } from '../../src/app/workspace/messages';
import { unreadable } from '../../src/client/failure';
import {
  type Answer,
  appClientLayer,
  json,
  transportFailure,
} from '../../src/client/test-transport';
import recorded from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import { inBar, openAccount, openTeamView, press, signOut } from './helpers';
import { closeApp, navigation, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

// Only the transport is replaced: the session, the stored choice and the screens run as they ship.
const stub = { answer: (() => Effect.never) as Answer, asked: 0 };
const stubClient = appClientLayer((request) => {
  stub.asked += 1;
  return stub.answer(request);
});

const entry = (id: string, name: string, slug = id) => ({
  id,
  name,
  slug,
  description: null,
  context: null,
  settings: {},
  repos: [],
  issue_prefix: 'WS',
  avatar_url: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});

const acme = entry('a', 'Acme');
const beta = entry('b', 'Beta');
const gamma = entry('c', 'Gamma');

const listing = (...workspaces: ReadonlyArray<unknown>) => {
  stub.answer = ({ url }) =>
    json(200, new URL(url).pathname === '/api/me' ? testAccount : workspaces);
};
const offline = () => {
  stub.answer = (request) => transportFailure(request);
};

/** Starts the app as a person opening it does: a start that is signed in opens Home. */
const start = () => renderApp({ client: stubClient });

/** Stops the app and starts it again over the same phone storage. */
const restart = async () => {
  await cleanup();
  await start();
};

/** Lets a failed attempt's repeats run out, as their delays pass. */
const repeatsPass = async () => {
  // In steps: the phone's stores answer in real time, and one long step can end before they have.
  for (let step = 0; step < 10; step += 1) await act(() => vi.advanceTimersByTimeAsync(500));
};

const bar = (name: string) =>
  screen.findByRole('button', { name: `Workspace: ${name}. Switch workspace` });

/** Waits until the choice of this workspace is saved: an app stopped before that opens on the one before it. */
const choiceSaved = async (id: string) => {
  const isSaved = async () => {
    const keys = await AsyncStorage.getAllKeys();
    const key = keys.find((name) => name.endsWith('/workspace/chosen'));
    return key !== undefined && (await AsyncStorage.getItem(key))?.includes(`"${id}"`) === true;
  };
  for (let turn = 0; turn < 50 && !(await isSaved()); turn += 1)
    await act(() => vi.advanceTimersByTimeAsync(10));
  expect(await isSaved()).toBe(true);
};

/** In the open picker, selects a row, then presses the button that switches. */
const selectAndSwitch = async (name: string) => {
  await userEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${name}`) }));
  await press(`Switch to ${name}`);
};
/** Selects a row in the open picker, then taps the button that switches twice before the app draws again. */
const selectAndSwitchTwice = async (name: string) => {
  await userEvent.press(await screen.findByRole('radio', { name }));
  // `userEvent` draws between two presses, which would close the picker before the second.
  const { onClick } = (await screen.findByRole('button', { name: `Switch to ${name}` })).props;
  const tap = { persist: () => {}, stopPropagation: () => {}, nativeEvent: {} };
  await act(async () => {
    onClick(tap);
    onClick(tap);
  });
};
/** Switches as a person does in the picker, opened from the bar. */
const switchTo = async (name: string) => {
  await userEvent.press(await screen.findByRole('button', { name: /^Workspace: / }));
  await selectAndSwitch(name);
};

/** Holds the next write of a key that ends with `key`, as a slow phone would; it still happens once released. */
const holdWrite = (key: string) => {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let waiting = true;
  vi.spyOn(AsyncStorage, 'setItem').mockImplementation(async (name, value) => {
    if (waiting && name.endsWith(key)) {
      waiting = false;
      reached.resolve();
      await released.promise;
    }
    await AsyncStorage.multiSet([[name, value]]);
  });
  return { held: reached.promise, release: () => act(async () => released.resolve()) };
};

/** Holds every read of a key that ends with `key`, as a slow phone would, until released. */
const holdRead = (key: string) => {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (name) => {
    if (name.endsWith(key)) {
      reached.resolve();
      await released.promise;
    }
    return (await AsyncStorage.multiGet([name]))[0]?.[1] ?? null;
  });
  return { held: reached.promise, release: () => act(async () => released.resolve()) };
};

afterEach(async () => {
  vi.restoreAllMocks();
  await closeApp();
  // A time a test sets is then never ahead of the app's clock, which starts at the real time.
  vi.useRealTimers();
  await AsyncStorage.clear();
});

beforeEach(async () => {
  stub.asked = 0;
  await signedIn();
});

describe('a start, signed in', () => {
  test('with one workspace opens it, with no list to choose from', async () => {
    listing(acme);
    await start();
    expect(await bar('Acme')).toBeOnTheScreen();
    expect(screen.queryByText('Choose a workspace')).not.toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
  });

  test('with several opens the first in the server order, then reopens on the one switched to', async () => {
    listing(beta, acme);
    await start();
    expect(await bar('Beta')).toBeOnTheScreen();
    await switchTo('Acme');
    expect(await bar('Acme')).toBeOnTheScreen();

    await choiceSaved('a');
    offline();
    await restart();
    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('skips a first entry that cannot be read for the first readable one', async () => {
    listing({ id: 7 }, gamma, acme);
    await start();
    expect(await bar('Gamma')).toBeOnTheScreen();
  });

  test('refused before any list loaded says, on the next start, that nothing is saved', async () => {
    stub.answer = () => json(401, {});
    await start();
    // The sign-in prompt opens over the screen, which hides what the screen says from a query by role.
    await screen.findAllByText('Signed out', { includeHiddenElements: true });

    await restart();
    expect(await screen.findByText('Nothing saved for this screen')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeOnTheScreen();
    expect(screen.queryByText('Loading your workspaces…')).not.toBeOnTheScreen();
  });

  test('with none says how to get access and offers a check again and signing out', async () => {
    listing();
    await start();
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(screen.getByText(/Ask a workspace owner to invite you/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Team|server/ })).not.toBeOnTheScreen();

    listing(acme);
    await press('Check again');
    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('whose first load fails says that nothing is saved, never that there is no workspace', async () => {
    offline();
    await start();
    await repeatsPass();
    expect(await screen.findByText('Nothing saved for this screen')).toBeOnTheScreen();
    expect(inBar('Server unreachable')).toBeOnTheScreen();
    expect(screen.queryByText('No workspace on this server')).not.toBeOnTheScreen();

    listing(acme);
    await press('Try again');
    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('tells two workspaces with the same name apart by slug', async () => {
    listing(
      entry('p1', 'Platform', 'platform-payments'),
      entry('p2', 'Platform', 'platform-payroll'),
    );
    await start();
    expect(await bar('Platform, platform-payments')).toBeOnTheScreen();
    await switchTo('Platform, platform-payroll');
    expect(await bar('Platform, platform-payroll')).toBeOnTheScreen();
  });

  test('with only entries that could not be read says so, never that there is no workspace', async () => {
    listing({ id: 7 });
    await start();
    expect(await screen.findByText('Your workspaces could not be shown')).toBeOnTheScreen();
    expect(screen.queryByText('No workspace on this server')).not.toBeOnTheScreen();
  });

  test('with only unreadable entries, checked again, opens the workspace once one can be read', async () => {
    listing({ id: 7 });
    await start();
    await screen.findByText('Your workspaces could not be shown');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeOnTheScreen();

    listing(acme);
    await press('Check again');

    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('shows a recorded reply with one added property and no failure', async () => {
    const [workspace] = recorded.response.body;
    const reply = [{ ...workspace, added_later: { kind: 'new' } }];
    stub.answer = (request) => json(200, request.url.endsWith('/api/agents') ? [] : reply);
    await start();
    await repeatsPass();
    // A failure shows as text: its box has a role no query by role finds.
    for (const failure of [
      unreadableWorkspaces.title,
      unreadableItemText,
      failureMessage(unreadable).what,
    ])
      expect(screen.queryByText(failure, { exact: false })).not.toBeOnTheScreen();
    expect(await bar(workspace.name)).toBeOnTheScreen();
  });
});

describe('the picker over another screen', () => {
  test('returns to that screen once it switched', async () => {
    listing(acme, beta);
    await start();
    await bar('Acme');
    await act(async () => navigation.navigate('About'));
    await act(async () => navigation.navigate('SwitchWorkspace'));
    await selectAndSwitch('Beta');

    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'About']);
    await act(async () => navigation.goBack());
    expect(await bar('Beta')).toBeOnTheScreen();
  });

  test('closes alone when the button is tapped twice at once', async () => {
    listing(acme, beta);
    await start();
    await bar('Acme');
    await act(async () => navigation.navigate('About'));
    await act(async () => navigation.navigate('SwitchWorkspace'));
    await selectAndSwitchTwice('Beta');

    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'About']);
  });

  test('keeps Home under it when the button is tapped twice at once', async () => {
    listing(acme, beta);
    await start();
    await press('Workspace: Acme. Switch workspace');
    const under = navigation.getRootState()?.routes[0]?.key;
    await selectAndSwitchTwice('Beta');

    expect(await bar('Beta')).toBeOnTheScreen();
    // A second close would replace the screen with a new one of the same name.
    expect(navigation.getRootState()?.routes.map((route) => route.key)).toEqual([under]);
  });
});

describe('a switch', () => {
  test('shows the next workspace from the top, while a load of the list keeps the place', async () => {
    // The renderer does not scroll, so this reads the command the list sends to the platform.
    const { default: commands } = await vi.importActual<{
      default: { scrollTo: (list: unknown, x: number, y: number, animated: boolean) => void };
    }>('react-native/Libraries/Components/ScrollView/ScrollViewCommands');
    const scrollTo = vi.spyOn(commands, 'scrollTo').mockImplementation(() => {});
    listing(acme, beta);
    await start();
    await bar('Acme');
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    scrollTo.mockClear();
    stub.asked = 0;

    // Opening the picker loads the list.
    await press('Workspace: Acme. Switch workspace');
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await press('Close');
    expect(stub.asked).toBeGreaterThan(0);
    expect(scrollTo).not.toHaveBeenCalled();

    await switchTo('Beta');
    await bar('Beta');
    await choiceSaved('b');
    expect(scrollTo.mock.calls.map(([, , y]) => y)).toEqual([0]);
  });

  test("shows none of the previous workspace's agents while the next one's copy is read", async () => {
    const agent = (name: string) => ({ id: name, name, status: 'idle', runtime_bound: true });
    stub.answer = (request) =>
      request.url.endsWith('/api/agents')
        ? json(200, [agent(request.headers['x-workspace-id'] === 'a' ? 'Builder' : 'Critic')])
        : json(200, [acme, beta]);
    await start();
    await openTeamView(/^Agents/);
    await switchTo('Beta');
    await screen.findByTestId('agent Critic');
    await switchTo('Acme');
    await screen.findByTestId('agent Builder');
    offline();
    const reading = holdRead('/b/agents');

    await switchTo('Beta');
    await act(() => reading.held);
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(screen.queryByTestId('agent Builder')).not.toBeOnTheScreen();

    await reading.release();
    expect(await screen.findByTestId('agent Critic')).toBeOnTheScreen();
  });
});

describe('signed out, with a saved list', () => {
  test('the picker shows its date, sends nothing and offers to sign in again in one place, which opens the prompt', async () => {
    listing(acme, beta);
    await start();
    await bar('Acme');
    stub.answer = () => json(401, {});
    await restart();
    await screen.findAllByText('Signed out', { includeHiddenElements: true });
    await restart();
    await press('Workspace: Acme. Switch workspace');
    await screen.findByRole('radio', { name: 'Beta, Not loaded yet' });
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SwitchWorkspace');
    const before = stub.asked;
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(stub.asked).toBe(before);

    await press('Sign in again');
    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');
  });
});

describe('an account with no workspace', () => {
  test('is told so with no date, and with the date once the list could not load', async () => {
    listing();
    await start();
    await screen.findByText('No workspace on this server');
    expect(screen.queryByText(/^Updated /)).not.toBeOnTheScreen();

    offline();
    await restart();
    await screen.findByText('No workspace on this server');
    await repeatsPass();

    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
    expect(screen.getByText('No workspace on this server')).toBeOnTheScreen();
  });
});

describe('the picker opened from a cold link', () => {
  const openPicker = async () => {
    listing(acme, beta);
    await renderApp({ initialUrl: '/workspace/switch', client: stubClient });
  };
  const routes = () => navigation.getRootState()?.routes.map((route) => route.name);

  test('closes onto the workspace switched to, which a restart opens again', async () => {
    await openPicker();
    await selectAndSwitch('Beta');
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(routes()).toEqual(['Home']);

    await choiceSaved('b');
    offline();
    await restart();
    expect(await bar('Beta')).toBeOnTheScreen();
  });

  test('closes with nothing switched onto the first workspace', async () => {
    await openPicker();
    await screen.findByRole('radio', { name: 'Beta' });
    await press('Close');
    expect(await bar('Acme')).toBeOnTheScreen();
    expect(routes()).toEqual(['Home']);
  });
});

describe('a lost workspace', () => {
  const onBeta = async (...workspaces: ReadonlyArray<unknown>) => {
    listing(acme, beta, gamma);
    await start();
    await switchTo('Beta');
    await bar('Beta');
    await choiceSaved('b');
    listing(...workspaces);
    await restart();
  };

  test('is named once, and the one workspace left opens', async () => {
    await onBeta(acme);
    expect(await screen.findByText('“Beta” is no longer available to you.')).toBeOnTheScreen();
    expect(await bar('Acme')).toBeOnTheScreen();
    await press('Dismiss');
    expect(screen.queryByText('“Beta” is no longer available to you.')).not.toBeOnTheScreen();

    await restart();
    await bar('Acme');
    expect(screen.queryByText('“Beta” is no longer available to you.')).not.toBeOnTheScreen();
  });

  test('with several left is named once, the first in the list opens, and the choice is forgotten', async () => {
    await onBeta(gamma, acme);
    expect(await screen.findByText('“Beta” is no longer available to you.')).toBeOnTheScreen();
    expect(await bar('Gamma')).toBeOnTheScreen();

    // Access to Beta comes back: the lost choice was removed, so nothing reopens it.
    listing(acme, beta, gamma);
    await restart();
    expect(await bar('Gamma')).toBeOnTheScreen();
    expect(screen.queryByText(/no longer available/)).not.toBeOnTheScreen();
  });

  test('that shared its name is named with its slug', async () => {
    listing(entry('p1', 'Platform', 'platform-pay'), entry('p2', 'Platform', 'platform-roll'));
    await start();
    await bar('Platform, platform-pay');
    listing(entry('p2', 'Platform', 'platform-roll'));
    await restart();
    expect(
      await screen.findByText('“Platform, platform-pay” is no longer available to you.'),
    ).toBeOnTheScreen();
  });

  test('with none left says how to get access', async () => {
    await onBeta();
    expect(await screen.findByText('“Beta” is no longer available to you.')).toBeOnTheScreen();
    expect(screen.getByText('No workspace on this server')).toBeOnTheScreen();
  });

  test('is not established by a list with an entry that could not be read', async () => {
    await onBeta(acme, { id: 7 });
    expect(await bar('Beta')).toBeOnTheScreen();
    await act(async () => {});
    expect(screen.queryByText(/no longer available/)).not.toBeOnTheScreen();
    await press('Workspace: Beta. Switch workspace');
    expect(await screen.findByRole('radio', { name: 'Beta, Shown now' })).toBeOnTheScreen();

    // The list saved from that reply still has Beta, so an offline start opens on it.
    offline();
    await restart();
    await repeatsPass();
    expect(await bar('Beta')).toBeOnTheScreen();
  });

  test('is not established by a failed load', async () => {
    listing(acme, beta);
    await start();
    await switchTo('Beta');
    await choiceSaved('b');
    offline();
    await restart();
    await repeatsPass();
    expect(await bar('Beta')).toBeOnTheScreen();
    await press('Workspace: Beta. Switch workspace');
    expect(await screen.findByText('Server unreachable')).toBeOnTheScreen();
    expect(screen.queryByText(/no longer available/)).not.toBeOnTheScreen();
  });
});

describe('a refresh that ends late', () => {
  test('leaves a newer choice and a dismissed notice as they are, after a restart too', async () => {
    listing(acme, beta, gamma);
    await start();
    await switchTo('Beta');
    await bar('Beta');
    await choiceSaved('b');
    listing(acme, gamma);
    await restart();
    const notice = '“Beta” is no longer available to you.';
    await screen.findByText(notice);
    await act(async () => {});
    const saving = holdWrite('/workspaces');
    // The picker loads the list as it opens.
    await press('Workspace: Acme. Switch workspace');
    await act(() => saving.held);

    await press('Dismiss');
    await selectAndSwitch('Gamma');
    await saving.release();

    expect(await bar('Gamma')).toBeOnTheScreen();
    expect(screen.queryByText(notice)).not.toBeOnTheScreen();
    offline();
    await restart();
    expect(await bar('Gamma')).toBeOnTheScreen();
    expect(screen.queryByText(notice)).not.toBeOnTheScreen();
  });

  test('brings nothing of the account back after signing out, on screen or on the phone', async () => {
    // Signed in with a code: its sign-out ends on the phone, with no token to withdraw from the server.
    await signedIn({ kind: 'session' });
    listing(acme, beta);
    await start();
    await switchTo('Beta');
    await bar('Beta');
    await choiceSaved('b');
    const saving = holdWrite('/workspace/chosen');
    await restart();
    await act(() => saving.held);
    offline();

    await openAccount();
    await signOut();
    await saving.release();

    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.filter((key) => key.includes(testAccount.id))).toEqual([]);
    await restart();
    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    expect(screen.queryByText('Beta')).not.toBeOnTheScreen();
  });
});
