import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import { Effect } from 'effect';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { shortDelay } from '../../src/design/delay';
import { ClientServicesContext } from '../../src/runtime/provider';
import recorded from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import { navigation, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

// Only the transport is replaced: the session, the stored choice and the screens run as they ship.
const stub = { answer: (() => Effect.never) as Answer, asked: 0 };
const stubClient = appClientLayer((request) => {
  stub.asked += 1;
  return stub.answer(request);
});
const withStubClient = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={stubClient}>{children}</ClientServicesContext.Provider>
);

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

const staleList = 'Your workspace list may be out of date.';

const listing = (...workspaces: ReadonlyArray<unknown>) => {
  stub.answer = () => json(200, workspaces);
};
const offline = () => {
  stub.answer = (request) => transportFailure(request);
};
const busyServer = () => {
  stub.answer = () => json(503, {});
};

/** Starts the app as a person opening it does: a start that is signed in opens the workspace. */
const start = () => renderApp({ wrapper: withStubClient });

/** Stops the app and starts it again over the same phone storage. */
const restart = async () => {
  await cleanup();
  await start();
};

/** Lets a failed attempt's repeats run out, as their delays pass. */
const repeatsPass = () => act(() => vi.advanceTimersByTimeAsync(5_000));

const bar = (name: string) =>
  screen.findByRole('button', { name: `Workspace: ${name}. Switch workspace` });

const press = async (name: string) => userEvent.press(await screen.findByRole('button', { name }));
const choose = async (name: string) =>
  userEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${name}`) }));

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
  await cleanup();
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
    expect(navigation.getCurrentRoute()?.name).toBe('Workspace');
  });

  test('with several lets the person choose once, and opens on that choice after a restart', async () => {
    listing(acme, beta);
    await start();
    expect(await screen.findByText('Choose a workspace')).toBeOnTheScreen();
    await choose('Beta');
    expect(await bar('Beta')).toBeOnTheScreen();

    offline();
    await restart();
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
    expect(screen.queryByText('Choose a workspace')).not.toBeOnTheScreen();
  });

  test('refused before any list loaded says, on the next start, that none has loaded yet', async () => {
    stub.answer = () => json(401, {});
    await start();
    // The sign-in prompt opens over the screen, which hides what the screen says from a query by role.
    await screen.findAllByText('You are signed out.', { includeHiddenElements: true });

    await restart();
    expect(await screen.findByText(/^Your workspaces have not been loaded yet/)).toBeOnTheScreen();
    expect(screen.queryByText('Loading your workspaces…')).not.toBeOnTheScreen();
  });

  test('with none says how to get access and offers refresh, sign-out and a change of server', async () => {
    listing();
    await start();
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(screen.getByText(/Ask a workspace owner to invite you/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Change server' })).toBeOnTheScreen();

    listing(acme);
    await press('Check again');
    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('whose first load fails tells the failure, never that there is no workspace', async () => {
    offline();
    await start();
    await repeatsPass();
    expect(await screen.findByText('The server cannot be reached.')).toBeOnTheScreen();
    expect(screen.queryByText('No workspace on this server')).not.toBeOnTheScreen();
    expect(screen.queryByText(staleList)).not.toBeOnTheScreen();

    listing(acme);
    await press('Try again');
    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('that failed keeps its notice in place, busy, while it is tried again once', async () => {
    offline();
    await start();
    await repeatsPass();
    await screen.findByRole('button', { name: 'Try again' });
    stub.answer = () => Effect.never;
    stub.asked = 0;

    await press('Try again');
    // Still there to take the second tap, which would otherwise land on what moved into its place.
    await press('Try again');

    await act(() => vi.advanceTimersByTimeAsync(shortDelay));
    await press('Loading your workspaces…');
    expect(screen.getByText('The server cannot be reached.')).toBeOnTheScreen();
    expect(stub.asked).toBe(1);
  });

  test('tells two workspaces with the same name apart by slug', async () => {
    listing(
      entry('p1', 'Platform', 'platform-payments'),
      entry('p2', 'Platform', 'platform-payroll'),
    );
    await start();
    expect(await screen.findByText('platform-payments')).toBeOnTheScreen();
    expect(screen.getByText('platform-payroll')).toBeOnTheScreen();
    await choose('Platform, platform-payroll');
    expect(await bar('Platform, platform-payroll')).toBeOnTheScreen();
  });

  test('shows the others and a placeholder for an entry that does not decode', async () => {
    listing(acme, { id: 7 }, { ...gamma, added_later: true });
    await start();
    expect(await screen.findByText('Acme')).toBeOnTheScreen();
    expect(screen.getByText('Gamma')).toBeOnTheScreen();
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
  });

  test('with only entries that could not be read never says there is no workspace', async () => {
    listing({ id: 7 });
    await start();
    expect(await screen.findByText('This item could not be shown.')).toBeOnTheScreen();
    expect(screen.queryByText('No workspace on this server')).not.toBeOnTheScreen();
  });

  test('shows a recorded reply with one added property and no failure', async () => {
    const [workspace] = recorded.response.body;
    listing({ ...workspace, added_later: { kind: 'new' } });
    await start();
    expect(await bar(workspace.name)).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });
});

describe('switching', () => {
  const onAcme = async () => {
    listing(acme, beta);
    await start();
    await choose('Acme');
    await bar('Acme');
  };

  test('is one tap away, with the workspace shown now marked in words', async () => {
    await onAcme();
    await press('Workspace: Acme. Switch workspace');
    expect(navigation.getCurrentRoute()?.name).toBe('SwitchWorkspace');
    const shown = await screen.findByRole('radio', { name: 'Acme, Shown now' });
    expect(shown).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Beta' })).toBeOnTheScreen();
  });

  test('to another shows only that workspace, and Close returns unchanged', async () => {
    await onAcme();
    await press('Workspace: Acme. Switch workspace');
    await press('Close');
    expect(await bar('Acme')).toBeOnTheScreen();

    await press('Workspace: Acme. Switch workspace');
    await choose('Beta');
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Workspace');
    expect(screen.queryByText('Acme')).not.toBeOnTheScreen();
  });

  test('from a list opened over another screen returns to that screen', async () => {
    await onAcme();
    await act(async () => navigation.navigate('About'));
    await act(async () => navigation.navigate('SwitchWorkspace'));
    await choose('Beta');

    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual([
      'Workspace',
      'About',
    ]);
    await act(async () => navigation.goBack());
    expect(await bar('Beta')).toBeOnTheScreen();
  });

  test('works offline from the saved list', async () => {
    await onAcme();
    offline();
    await restart();
    await press('Workspace: Acme. Switch workspace');
    await choose('Beta');
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(screen.queryByText('Acme')).not.toBeOnTheScreen();
  });

  test("shows none of the previous workspace's agents while the next one's copy is read", async () => {
    const agent = (name: string) => ({ id: name, name, status: 'idle', runtime_bound: true });
    stub.answer = (request) =>
      request.url.endsWith('/api/agents')
        ? json(200, [agent(request.headers['x-workspace-id'] === 'a' ? 'Builder' : 'Critic')])
        : json(200, [acme, beta]);
    await start();
    await choose('Beta');
    await screen.findByTestId('agent Critic');
    await press('Workspace: Beta. Switch workspace');
    await choose('Acme');
    await screen.findByTestId('agent Builder');
    offline();
    const reading = holdRead('/b/agents');

    await press('Workspace: Acme. Switch workspace');
    await choose('Beta');
    await act(() => reading.held);
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(screen.queryByTestId('agent Builder')).not.toBeOnTheScreen();

    await reading.release();
    expect(await screen.findByTestId('agent Critic')).toBeOnTheScreen();
  });
});

describe('a failed refresh', () => {
  test('with none chosen marks the list to choose from as stale, and a success clears it', async () => {
    listing(acme, beta);
    await start();
    await screen.findByText('Choose a workspace');
    busyServer();
    await press('Refresh workspaces');
    await repeatsPass();

    expect(await screen.findByText(staleList)).toBeOnTheScreen();
    expect(screen.getByText(/^The server had a problem\./)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Acme' })).toBeOnTheScreen();

    listing(acme, beta, gamma);
    await press('Try again');
    expect(await screen.findByRole('radio', { name: 'Gamma' })).toBeOnTheScreen();
    expect(screen.queryByText(staleList)).not.toBeOnTheScreen();
  });

  test('with no workspace on the server marks that answer as stale', async () => {
    listing();
    await start();
    await screen.findByText('No workspace on this server');
    busyServer();
    await press('Check again');
    await repeatsPass();

    expect(await screen.findByText(staleList)).toBeOnTheScreen();
    expect(screen.getByText('No workspace on this server')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });

  test('keeps the dated list and the choice readable after an offline restart, with a retry', async () => {
    listing(acme, beta);
    await start();
    await choose('Beta');
    await bar('Beta');
    offline();
    await restart();
    await repeatsPass();
    await press('Workspace: Beta. Switch workspace');

    expect(await screen.findByText(staleList)).toBeOnTheScreen();
    expect(screen.getByText(/^The server cannot be reached\./)).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Beta, Shown now' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Acme' })).toBeOnTheScreen();

    listing(acme, beta, gamma);
    await press('Try again');
    expect(await screen.findByRole('radio', { name: 'Gamma' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Beta, Shown now' })).toBeOnTheScreen();
    expect(screen.queryByText(staleList)).not.toBeOnTheScreen();
  });
});

describe('signed out, with a saved list', () => {
  test('a refresh on the switcher offers to sign in again', async () => {
    listing(acme, beta);
    await start();
    await choose('Acme');
    await bar('Acme');
    stub.answer = () => json(401, {});
    await restart();
    await screen.findAllByText('You are signed out.', { includeHiddenElements: true });
    await restart();
    await press('Workspace: Acme. Switch workspace');
    await screen.findByRole('radio', { name: 'Beta' });
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeOnTheScreen();

    await press('Refresh workspaces');
    expect(await screen.findByRole('button', { name: 'Sign in again' })).toBeOnTheScreen();
    expect(screen.getByText(staleList)).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SwitchWorkspace');
  });
});

describe('the switcher opened from a cold link', () => {
  const openSwitcher = async () => {
    listing(acme, beta);
    await renderApp({ initialUrl: '/workspace/switch', wrapper: withStubClient });
  };
  const routes = () => navigation.getRootState()?.routes.map((route) => route.name);

  test('closes onto the workspace chosen, which a restart opens again', async () => {
    await openSwitcher();
    await choose('Beta');
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(routes()).toEqual(['Workspace']);

    offline();
    await restart();
    expect(await bar('Beta')).toBeOnTheScreen();
  });

  test('closes with nothing chosen onto the list to choose from', async () => {
    await openSwitcher();
    await screen.findByRole('radio', { name: 'Beta' });
    await press('Close');
    expect(await screen.findByText('Choose a workspace')).toBeOnTheScreen();
    expect(routes()).toEqual(['Workspace']);
  });
});

describe('a lost workspace', () => {
  const onBeta = async (...workspaces: ReadonlyArray<unknown>) => {
    listing(acme, beta, gamma);
    await start();
    await choose('Beta');
    await bar('Beta');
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

  test('with several left opens the list to choose from, without it, and forgets the choice', async () => {
    await onBeta(acme, gamma);
    expect(await screen.findByText('“Beta” is no longer available to you.')).toBeOnTheScreen();
    expect(screen.getByText('Choose a workspace')).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: 'Beta' })).not.toBeOnTheScreen();

    // Access to Beta comes back: the lost choice was removed, so nothing reopens it.
    listing(acme, beta, gamma);
    await restart();
    expect(await screen.findByRole('radio', { name: 'Beta' })).toBeOnTheScreen();
    expect(screen.getByText('Choose a workspace')).toBeOnTheScreen();
    // A second start, over the list that has Beta again, still asks rather than reopening it.
    await restart();
    expect(await screen.findByText('Choose a workspace')).toBeOnTheScreen();
    expect(
      screen.queryByRole('button', { name: 'Workspace: Beta. Switch workspace' }),
    ).not.toBeOnTheScreen();
  });

  test('that shared its name is named with its slug', async () => {
    listing(entry('p1', 'Platform', 'platform-pay'), entry('p2', 'Platform', 'platform-roll'));
    await start();
    await choose('Platform, platform-pay');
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
    await choose('Beta');
    busyServer();
    await restart();
    await repeatsPass();
    expect(await bar('Beta')).toBeOnTheScreen();
    // The list's failure is told on the switcher, beside the list it concerns.
    await press('Workspace: Beta. Switch workspace');
    expect(await screen.findByText(staleList)).toBeOnTheScreen();
    expect(screen.getByText(/^The server had a problem\./)).toBeOnTheScreen();
    expect(screen.queryByText(/no longer available/)).not.toBeOnTheScreen();
  });
});

describe('a refresh that ends late', () => {
  test('leaves a newer choice and a dismissed notice as they are, after a restart too', async () => {
    listing(acme, beta, gamma);
    await start();
    await choose('Beta');
    await bar('Beta');
    listing(acme, gamma);
    await restart();
    const notice = '“Beta” is no longer available to you.';
    await screen.findByText(notice);
    await act(async () => {});
    const saving = holdWrite('/workspaces');
    await press('Refresh workspaces');
    await act(() => saving.held);

    await press('Dismiss');
    await choose('Gamma');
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
    await choose('Beta');
    await bar('Beta');
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _body, buttons) =>
      buttons?.find((button) => button.style === 'destructive')?.onPress?.(),
    );
    const saving = holdWrite('/workspace/chosen');
    await restart();
    await act(() => saving.held);
    offline();

    await press('Account');
    await press('Sign out');
    await saving.release();

    expect(await screen.findByText(`Sign in to ${testServerUrl}`)).toBeOnTheScreen();
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.filter((key) => key.includes(testAccount.id))).toEqual([]);
    await restart();
    expect(await screen.findByText(`Sign in to ${testServerUrl}`)).toBeOnTheScreen();
    expect(screen.queryByText('Beta')).not.toBeOnTheScreen();
  });
});
