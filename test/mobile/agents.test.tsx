/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react-native';
import { Duration, Effect, Layer } from 'effect';
import type { HttpClientRequest } from 'effect/http';
import { Socket } from 'effect/socket';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { parameters } from '../../src/client/parameters';
import { AnsweringSocket, type FakeSocket } from '../../src/client/test-socket';
import {
  type Answer,
  appClientLayer,
  json,
  transportFailure,
} from '../../src/client/test-transport';
import { loadPolicy } from '../../src/services/load-policy';
import { press, record } from './helpers';
import { navigation, renderApp } from './render-app';
import { signedIn } from './signed-in';

// Only the transport is replaced: the session, the workspace choice, the agent list and the screens run as they ship.
type Reply = (request: HttpClientRequest.HttpClientRequest) => ReturnType<Answer>;
const stub = {
  agents: (() => Effect.never) as Reply,
  agentRequests: 0,
  offline: false,
  /** How the server answers a dial: accepts it, refuses it as it does a guest's, or never. */
  live: 'accepted' as 'accepted' | 'guest' | 'unanswered',
  sockets: [] as Array<FakeSocket>,
};
const socketLayer = Layer.succeed(Socket.WebSocketConstructor, (url: string) => {
  const socket = new AnsweringSocket(url);
  stub.sockets.push(socket);
  setTimeout(() => {
    if (stub.offline || stub.live === 'unanswered') return;
    socket.open();
    if (stub.live === 'accepted') return socket.receive({ type: 'auth_ack' });
    socket.receive({ error: 'not a member of this workspace' });
    socket.drop();
  });
  return socket;
});
const stubClient = appClientLayer(
  (request) => {
    if (stub.offline) return transportFailure(request);
    if (!request.url.endsWith('/api/agents')) return json(200, [acme]);
    stub.agentRequests += 1;
    return stub.agents(request);
  },
  { sockets: socketLayer },
);

const acme = { id: 'a', name: 'Acme', slug: 'acme' };
const agent = (name: string, fields: Record<string, unknown> = {}) => ({
  id: name,
  workspace_id: 'a',
  name,
  status: 'idle',
  runtime_bound: true,
  ...fields,
});

const agents = (...list: ReadonlyArray<unknown>) => {
  stub.agents = () => json(200, list);
};

const start = () => renderApp({ initialUrl: '/workspace', client: stubClient });
const restart = async () => {
  await cleanup();
  await start();
};
/** Lets a failed attempt's repeats run out, as their delays pass. */
const repeatsPass = () => act(() => vi.advanceTimersByTimeAsync(5_000));
/** Waits until the agent's row shows `status`, and returns the row. */
const row = (name: string, status: string) =>
  waitFor(() => {
    const shown = screen.getByTestId(`agent ${name}`);
    expect(within(shown).getByText(status)).toBeOnTheScreen();
    return shown;
  });
const pass = (duration: Duration.Duration) =>
  act(() => vi.advanceTimersByTimeAsync(Duration.toMillis(duration)));
const event = (type: string) => act(() => stub.sockets.at(-1)?.receive({ type }));
const controls = () => screen.queryAllByRole('button', { name: /refresh|try again/i });
const date = () => screen.queryByText(/^Updated /);

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
});

beforeEach(async () => {
  stub.agentRequests = 0;
  stub.offline = false;
  stub.live = 'accepted';
  stub.sockets = [];
  stub.agents = () => Effect.never;
  await signedIn();
});

describe('the agents of the chosen workspace', () => {
  test('show each status in words, and one the app does not know as unknown', async () => {
    agents(
      agent('Builder', { status: 'working' }),
      agent('Critic'),
      agent('Scout', { status: 'blocked' }),
      agent('Verifier', { status: 'error' }),
      agent('Lens', { runtime_availability: 'offline' }),
      agent('Sage', { status: 'dreaming' }),
    );
    await start();
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(await row('Critic', 'Idle')).toBeOnTheScreen();
    expect(await row('Scout', 'Blocked')).toBeOnTheScreen();
    expect(await row('Verifier', 'Failed')).toBeOnTheScreen();
    expect(await row('Lens', 'Offline')).toBeOnTheScreen();
    expect(await row('Sage', 'Unknown')).toBeOnTheScreen();
    expect(
      screen.getByText(
        '6 agents · 1 working · 1 idle · 1 failed · 1 offline · 1 blocked · 1 unknown',
      ),
    ).toBeOnTheScreen();
  });

  test('reopen offline with the same agents and when they loaded', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.offline = true;
    await restart();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    await repeatsPass();
    expect(date()).toBeOnTheScreen();
    // The connection bar's, the only one.
    expect(controls()).toHaveLength(1);
  });

  test('are replaced on the next start', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    agents(agent('Critic'));
    await restart();
    expect(await row('Critic', 'Idle')).toBeOnTheScreen();
    expect(screen.queryByTestId('agent Builder')).not.toBeOnTheScreen();
  });

  test('show a placeholder for an entry that does not decode, and the others', async () => {
    agents(agent('Builder'), { id: 7 }, agent('Critic'));
    await start();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    expect(await row('Critic', 'Idle')).toBeOnTheScreen();
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
  });

  test('show a placeholder, never an empty workspace, when no entry decodes', async () => {
    agents({ id: 7 });
    await start();
    expect(await screen.findByText('This item could not be shown.')).toBeOnTheScreen();
    expect(screen.queryByText('No agents in this workspace')).not.toBeOnTheScreen();
  });
});

describe('without a copy', () => {
  test('loading, the list says so', async () => {
    await start();
    expect(await screen.findByText('Loading agents…')).toBeOnTheScreen();
  });

  test('signed out before any load, the list says nothing is saved', async () => {
    stub.agents = () => json(401, {});
    await start();
    // The sign-in prompt opens over the screen, which hides what the screen says from a query by role.
    await screen.findAllByText('Signed out', { includeHiddenElements: true });

    await restart();
    expect(await screen.findByText('Nothing saved for this screen')).toBeOnTheScreen();
    expect(screen.queryByText('Loading agents…')).not.toBeOnTheScreen();
  });

  test('an empty list says the workspace has no agents', async () => {
    agents();
    await start();
    expect(await screen.findByText('No agents in this workspace')).toBeOnTheScreen();
    expect(screen.queryByText(/ agents? · |^0 agents/)).not.toBeOnTheScreen();
  });

  test('a failed load says nothing is saved, never that there are no agents', async () => {
    agents(agent('Builder'));
    stub.agents = (request) => transportFailure(request);
    await start();
    await repeatsPass();
    expect(await screen.findByText('Nothing saved for this screen')).toBeOnTheScreen();
    expect(screen.queryByText('No agents in this workspace')).not.toBeOnTheScreen();

    agents(agent('Builder'));
    await press('Try again');
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
  });
});

describe('a try again of agents that never loaded', () => {
  test('dials at once too, however long the next dial was to wait', async () => {
    stub.offline = true;
    stub.agents = (request) => transportFailure(request);
    await AsyncStorage.setItem(
      'environment/e0/account/account-1/workspaces',
      record({ workspaces: [acme], unreadable: 0, loadedAt: 0 }),
    );
    await start();
    await screen.findByRole('button', { name: /^Workspace: / });
    // Each failed dial doubles the wait for the next: the last one here is at least 12 seconds.
    const failedDials = 4;
    for (let failed = 0; failed < failedDials; failed++) {
      await act(() => stub.sockets.at(-1)?.drop());
      for (let waited = 0; waited < 20 && stub.sockets.length < failed + 2; waited++)
        await pass(Duration.seconds(1));
    }
    await act(() => stub.sockets.at(-1)?.drop());
    await pass(Duration.seconds(1));
    expect(stub.sockets).toHaveLength(failedDials + 1);

    stub.offline = false;
    agents(agent('Builder'));
    await press('Try again');
    await pass(Duration.seconds(1));
    expect(stub.sockets).toHaveLength(failedDials + 2);
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
  });
});

describe('while live', () => {
  test('the agents show no date, however long the screen is open', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');
    await pass(Duration.minutes(5));
    expect(date()).not.toBeOnTheScreen();
    expect(stub.sockets).toHaveLength(1);
    expect(stub.agentRequests).toBe(1);
  });

  test('a change arrives in its row and the summary, with no word of a refresh', async () => {
    agents(agent('Builder'), agent('Critic'));
    await start();
    await row('Builder', 'Idle');
    await pass(dateDelay);

    // Slower than the busy delay, so a reload that showed itself would have.
    stub.agents = () =>
      Effect.delay(
        Effect.succeed(json(200, [agent('Builder', { status: 'working' }), agent('Critic')])),
        Duration.seconds(3),
      );
    await event('agent:status');
    await pass(Duration.seconds(2));
    expect(screen.queryByText('Refreshing…')).not.toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();

    await pass(Duration.seconds(2));
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(screen.getByText('2 agents · 1 working · 1 idle')).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^agent /).map((shown) => shown.props.testID)).toEqual([
      'agent Builder',
      'agent Critic',
    ]);
  });
});

describe('the date of a saved copy', () => {
  test('stays away when a drop recovers within the short wait', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    await act(() => stub.sockets.at(-1)?.drop());
    for (let waited = 0; waited < 8; waited++) {
      await pass(Duration.seconds(1));
      expect(date()).not.toBeOnTheScreen();
    }
    expect(stub.sockets).toHaveLength(2);
    expect(stub.agentRequests).toBe(2);
  });

  test('shows with nothing to press once live updates stay down, and goes when they are back', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.offline = true;
    await act(() => stub.sockets.at(-1)?.drop());
    await pass(Duration.sum(parameters.pauseDelay, dateDelay));
    expect(date()).toBeOnTheScreen();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);

    stub.offline = false;
    agents(agent('Builder', { status: 'working' }));
    await pass(parameters.liveResumeBound);
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('shows with nothing to press when a reload gets no answer, while live updates still run', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.agents = () => Effect.never;
    await event('agent:status');
    expect(date()).not.toBeOnTheScreen();
    await pass(Duration.sum(dateDelay, Duration.seconds(1)));
    expect(date()).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    expect(screen.queryByText('Refreshing…')).not.toBeOnTheScreen();
  });

  test('stays for a guest, who is offered nothing to press and is not asked to sign in', async () => {
    stub.live = 'guest';
    agents(agent('Builder', { status: '' }));
    await start();
    expect(await row('Builder', 'Unknown')).toBeOnTheScreen();
    expect(await screen.findByText(/^Updated /)).toBeOnTheScreen();
    await pass(Duration.minutes(5));
    expect(stub.sockets).toHaveLength(1);
    expect(date()).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);
    expect(screen.queryByText(/sign in again/i)).not.toBeOnTheScreen();
  });

  test('stands alone beside the sign-in notice when the sign-in was refused', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.agents = () => json(401, {});
    await event('agent:status');
    await screen.findByText('Sign in again');
    await act(async () => navigation.goBack());
    expect(await screen.findByText(/^Updated /)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);
  });
});

describe('a failed reload', () => {
  test('keeps the agents and shows their date with no banner, until the app’s next one succeeds', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.agents = (request) => transportFailure(request);
    await event('agent:status');
    await repeatsPass();
    expect(date()).toBeOnTheScreen();
    expect(screen.queryByText(/The server cannot be reached\./)).not.toBeOnTheScreen();
    // The connection bar's, the only one.
    expect(controls()).toHaveLength(1);
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();

    agents(agent('Builder', { status: 'working' }));
    await pass(loadPolicy.retry.first);
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('that times out shows the date, and never offers to sign in', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.agents = () => Effect.never;
    await event('agent:status');
    await pass(parameters.waitLimit);
    expect(date()).toBeOnTheScreen();
    expect(controls()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeOnTheScreen();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
  });
});
