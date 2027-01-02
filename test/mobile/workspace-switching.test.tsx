/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { Profiler, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { appClientLayer, json, transportFailure } from '../../src/client/test-transport';
import { colorsOf } from '../../src/design/palette';
import {
  heading,
  inBar,
  listLoaded,
  openFromMenu,
  openMenu,
  openSwitcher,
  press,
  routes,
} from './helpers';
import { navigation, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

// Only the transport is replaced. Each workspace answers with one agent named after it, so a row tells whose it is.
const named = (id: string, name: string) => ({ id, name, slug: id });
const acme = named('acme', 'Acme');
const beta = named('beta', 'Beta');
const gamma = named('gamma', 'Gamma');

/** The one idle agent of a workspace. */
const idle = (id: string) => ({
  id,
  workspace_id: id,
  name: `${id} agent`,
  status: 'idle',
  runtime_bound: true,
});
const working = (name: string) => ({ ...idle('beta'), id: name, name, status: 'working' });

const stub = {
  offline: false,
  listFails: false,
  listStatus: 500,
  list: [acme] as ReadonlyArray<unknown>,
  /** The agents of each workspace, in place of its one idle agent. */
  agents: {} as Readonly<Record<string, ReadonlyArray<unknown>>>,
  /** The computers of each workspace, by whether each is online; none unless set. */
  computers: {} as Readonly<Record<string, ReadonlyArray<'online' | 'offline'>>>,
  asked: [] as Array<string>,
};
const stubClient = appClientLayer((request) => {
  if (stub.offline) return transportFailure(request);
  if (request.url.endsWith('/api/me')) return json(200, testAccount);
  if (request.url.endsWith('/api/runtimes'))
    return json(
      200,
      (stub.computers[request.headers['x-workspace-id'] ?? ''] ?? []).map((status, at) => ({
        id: `r${at}`,
        name: `Claude (host-${at})`,
        runtime_mode: 'local',
        status,
      })),
    );
  if (request.url.endsWith('/api/chat/pending-tasks') && !stub.listFails)
    return json(200, { tasks: [] });
  if (!request.url.endsWith('/api/agents'))
    return stub.listFails ? json(stub.listStatus, {}) : json(200, stub.list);
  const id = request.headers['x-workspace-id'] ?? '';
  stub.asked.push(id);
  return json(200, stub.agents[id] ?? [idle(id)]);
});

const start = () => renderApp({ initialUrl: '/workspace', client: stubClient });
const restart = async () => {
  await cleanup();
  await start();
};
/** In steps: the phone's stores answer in real time, and one long step can end before they have. */
const pass = async (milliseconds: number) => {
  for (let left = milliseconds; left > 0; left -= 250)
    await act(() => vi.advanceTimersByTimeAsync(Math.min(left, 250)));
};
/** Lets a switch settle and its load end. */
const settle = () => pass(1_000);
/** Lets a failed attempt's repeats run out, as their delays pass. */
const repeatsPass = () => pass(5_000);

const bar = (name: string) => screen.findByText(name);
const agentOf = (id: string) => `agent ${id} agent`;
const row = (name: string) => screen.getByRole('button', { name });
/** The row of a workspace that is not on screen, by the words on it. */
const other = (words: string) => row(`${words}, switch to this workspace`);
const openPicker = async () => {
  await openSwitcher();
  await screen.findByRole('button', { name: 'Close' });
};

/** Switches in the picker, which opens over any screen. */
const switchTo = async (words: string) => {
  await openPicker();
  await userEvent.press(other(words));
};

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
  vi.restoreAllMocks();
});

beforeEach(async () => {
  Object.assign(stub, {
    offline: false,
    listFails: false,
    listStatus: 500,
    list: [acme, beta, gamma],
    agents: {},
    computers: {},
    asked: [],
  });
  await signedIn();
});

/** The app open on Acme, its agents shown. */
const onAcme = async () => {
  await start();
  await bar('Acme');
  await screen.findByTestId(agentOf('acme'));
  await listLoaded();
};

describe('the name of the workspace', () => {
  test('is plain text on a place and on a list, and the full menu alone leads to the others', async () => {
    await renderApp({ client: stubClient, initialUrl: '/workspace/team' });
    expect(await bar('Acme')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Acme/ })).not.toBeOnTheScreen();
    await openFromMenu('Workspace: Acme. Switch workspace');
    expect(routes()).toEqual(['Places:Team', 'SwitchWorkspace']);
    await userEvent.press(await screen.findByRole('button', { name: /^Beta, / }));
    await settle();
    expect(routes()).toEqual(['Places:Team']);
    expect(heading()[0]).toBe('Beta');
    await openFromMenu(/^Agents/);
    expect(heading()).toEqual(['Beta', 'Agents', '1 agent · 1 idle']);
  });

  test('has its slug beside it when another workspace has the same one', async () => {
    stub.list = [named('acme', 'Twin'), named('beta', 'Twin'), gamma];
    await start();
    expect(await bar('Twin, acme')).toBeOnTheScreen();
  });

  test('has the same initial in the full menu and in the picker, in upper case', async () => {
    stub.list = [named('acme', 'acme'), named('beta', 'beta')];
    await renderApp({ client: stubClient });
    expect((await openMenu()).getByText('A')).toBeOnTheScreen();
    await openPicker();
    expect(within(row('acme, Shown now')).getByText('A')).toBeOnTheScreen();
    expect(within(other('beta')).getByText('B')).toBeOnTheScreen();
  });
});

describe('the picker', () => {
  test('marks the workspace on screen, and one tap on another switches to it and closes', async () => {
    await onAcme();
    await openPicker();
    expect(row('Acme, Shown now')).toBeSelected();
    expect(row('Acme, Shown now')).toHaveStyle({
      backgroundColor: colorsOf('selectric', 'L').selected,
    });
    expect(other('Beta')).not.toBeSelected();
    expect(screen.queryByRole('button', { name: /^Switch/ })).not.toBeOnTheScreen();

    await userEvent.press(other('Beta'));
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(await screen.findByTestId(agentOf('beta'))).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Agents');
  });

  test.each(['Close', 'Acme, Shown now'])('closes by “%s” with nothing changed', async (name) => {
    await onAcme();
    await openPicker();
    await press(name);
    expect(await bar('Acme')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Agents');
    expect(await screen.findByTestId(agentOf('acme'))).toBeOnTheScreen();
  });

  test('offline says so once and marks only what was never loaded, which can still be switched to', async () => {
    await onAcme();
    await settle();
    await switchTo('Beta');
    await settle();
    await openPicker();
    expect(screen.queryByText('Not loaded yet')).not.toBeOnTheScreen();

    stub.offline = true;
    await restart();
    await openPicker();
    await repeatsPass();
    expect(screen.getAllByText('Server unreachable')).toHaveLength(1);
    expect(other('Acme')).toBeOnTheScreen();
    expect(row('Beta, Shown now')).toBeOnTheScreen();
    expect(screen.getAllByText('Not loaded yet')).toHaveLength(1);

    await userEvent.press(other('Gamma, Not loaded yet'));
    expect(await bar('Gamma')).toBeOnTheScreen();
    expect(screen.queryByTestId(agentOf('beta'))).not.toBeOnTheScreen();
  });

  test('follows the connection as it is when it opens, though the app never restarted', async () => {
    await onAcme();
    await settle();
    stub.offline = true;
    await switchTo('Beta');
    await settle();
    await openPicker();
    await repeatsPass();
    expect(screen.getAllByText('Server unreachable')).toHaveLength(1);
    expect(row('Beta, Shown now, Not loaded yet')).toBeOnTheScreen();
    expect(other('Gamma, Not loaded yet')).toBeOnTheScreen();

    await press('Close');
    stub.offline = false;
    await openPicker();
    await settle();
    expect(screen.queryByText('Server unreachable')).not.toBeOnTheScreen();
    expect(screen.queryByText('Not loaded yet')).not.toBeOnTheScreen();
  });

  test('tells that the list failed to refresh in the bar alone, on the agents and on the list', async () => {
    stub.listFails = true;
    stub.list = [acme, beta];
    await start();
    await repeatsPass();
    stub.listFails = false;
    await press('Try again');
    await bar('Acme');
    stub.listFails = true;
    await openPicker();
    await repeatsPass();
    expect(screen.getAllByText('Server problem')).toHaveLength(1);
    expect(screen.queryByText('This list may be out of date.')).not.toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: /refresh|try again/i })).toHaveLength(1);
    await press('Close');
    await bar('Acme');
    expect(inBar('Server problem')).toBeOnTheScreen();
  });

  test('says itself that the list may be out of date when the server refused it', async () => {
    await onAcme();
    Object.assign(stub, { listFails: true, listStatus: 429 });
    await openPicker();
    await settle();
    expect(screen.getByText('This list may be out of date.')).toBeOnTheScreen();
    expect(screen.queryByText('Server problem')).not.toBeOnTheScreen();
  });

  test('loads the list again by “Try again” after it failed', async () => {
    stub.list = [acme, beta];
    await onAcme();
    stub.listFails = true;
    await openPicker();
    await repeatsPass();
    expect(screen.getByText('Server problem')).toBeOnTheScreen();
    stub.listFails = false;
    stub.list = [acme, beta, gamma];

    await press('Try again');
    expect(await screen.findByRole('button', { name: /^Gamma/ })).toBeOnTheScreen();
    // The bar tells the end of the whole try, which the other lists' loads may outlast this one's.
    await waitFor(() => expect(screen.queryByText('Server problem')).not.toBeOnTheScreen());
  });

  test('says that a workspace could not be shown, beside the others', async () => {
    stub.list = [acme, { id: 7 }, beta];
    await onAcme();
    await openPicker();
    expect(other('Beta')).toBeOnTheScreen();
    expect(screen.getAllByText('This item could not be shown.')).toHaveLength(1);
  });

  test('stops marking a workspace once its agents load behind the picker, though the list still fails', async () => {
    await onAcme();
    await settle();
    stub.listFails = true;
    await restart();
    await bar('Acme');
    await repeatsPass();
    await switchTo('Beta, Not loaded yet');
    await openPicker();
    expect(row('Beta, Shown now, Not loaded yet')).toBeOnTheScreen();
    await settle();
    expect(row('Beta, Shown now')).toBeOnTheScreen();
    expect(other('Gamma, Not loaded yet')).toBeOnTheScreen();
  });
});

/** What is told of each commit of the app under `Recorded`. */
const commits = { told: () => {} };
const Recorded = ({ children }: { readonly children: ReactNode }) => (
  // Told after the commit, before the next.
  <Profiler id="app" onRender={() => queueMicrotask(() => commits.told())}>
    {children}
  </Profiler>
);

/**
 * Runs `change` and lets the app take it in with React drawing every state on the way, as it does on a phone. Under
 * `act` it draws only the last one.
 */
const drawingEachState = async (change: () => unknown) => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    await change();
    await vi.advanceTimersByTimeAsync(1_000);
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = true;
  }
};

describe('the state of Team', () => {
  // Before the app closes, which commits once more with nothing on screen to read.
  afterEach(() => {
    commits.told = () => {};
  });

  const onAcme = '1 computer offline · 1 agent';

  test('after a switch is never the previous workspace’s, not for one commit', async () => {
    //* Given
    stub.agents = { beta: [working('one'), working('two')] };
    stub.computers = { acme: ['offline'], beta: ['online', 'online'] };
    /** The name of the workspace and the line, as each commit drew them. */
    const drawn: Array<{ readonly named: string | undefined; readonly line: string | undefined }> =
      [];
    await renderApp({ client: stubClient, initialUrl: '/workspace/team', wrapper: Recorded });
    commits.told = () => {
      const [named, , line] = heading();
      drawn.push({ named, line });
    };
    await screen.findByText(onAcme);
    await settle();
    await openPicker();
    const { onClick } = other('Beta').props;
    // A phone slow to read the next workspace's copy, which leaves the time to show another's.
    const reading = Promise.withResolvers<void>();
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
      if (/\/beta\/(agents|runtimes)$/.test(key)) await reading.promise;
      return (await AsyncStorage.multiGet([key]))[0]?.[1] ?? null;
    });

    //* When
    await drawingEachState(() =>
      onClick({ persist: () => {}, stopPropagation: () => {}, nativeEvent: {} }),
    );
    const waiting = heading();
    await drawingEachState(() => reading.resolve());
    await settle();

    //* Then
    expect(waiting).toEqual(['Beta', 'Team', ' ']);
    expect(heading()).toEqual(['Beta', 'Team', '2 agents · 2 computers online']);
    expect(routes()).toEqual(['Places:Team']);
    const onBeta = drawn.filter(({ named }) => named === 'Beta');
    expect(onBeta).not.toHaveLength(0);
    expect(onBeta.filter(({ line }) => line === onAcme)).toEqual([]);
  });
});
