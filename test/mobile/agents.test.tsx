/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react-native';
import { Duration, Effect, Layer } from 'effect';
import type { HttpClientRequest } from 'effect/http';
import { Socket } from 'effect/socket';
import { StyleSheet } from 'react-native';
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
import { closeApp, navigation, realWorkEnds, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

// Only the transport is replaced: the session, the workspace choice, the agent list and the screens run as they ship.
type Reply = (request: HttpClientRequest.HttpClientRequest) => ReturnType<Answer>;
const stub = {
  agents: (() => Effect.never) as Reply,
  tasks: (() => json(200, [])) as Reply,
  runtimes: [] as ReadonlyArray<unknown>,
  agentRequests: 0,
  offline: false,
  /** The path of a list the server has a problem with. */
  failing: undefined as string | undefined,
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
    if (stub.failing !== undefined && request.url.endsWith(stub.failing)) return json(500, {});
    if (request.url.endsWith('/api/agent-task-snapshot')) return stub.tasks(request);
    if (request.url.endsWith('/api/agent-activity-30d')) return json(200, []);
    if (request.url.endsWith('/api/autopilots')) return json(200, { autopilots: [] });
    if (request.url.endsWith('/api/autopilots/usage')) return json(200, { reached: null });
    if (request.url.endsWith('/api/squads')) return json(200, []);
    if (request.url.endsWith('/api/chat/pending-tasks')) return json(200, { tasks: [] });
    if (request.url.endsWith('/members')) return json(200, []);
    if (request.url.endsWith('/api/runtimes')) return json(200, stub.runtimes);
    if (request.url.endsWith('/api/me')) return json(200, testAccount);
    if (request.url.endsWith('/api/skills')) return json(200, []);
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

const task = (id: string, owner: string, status: string, fields: Record<string, unknown> = {}) => ({
  id,
  agent_id: owner,
  status,
  issue_id: `issue-${id}`,
  issue_identifier: `APP-${id}`,
  issue_title: `Title of ${id}`,
  created_at: new Date(Date.now() - 38 * 60_000).toISOString(),
  started_at: status === 'running' ? new Date(Date.now() - 12 * 60_000).toISOString() : null,
  ...fields,
});
const groups = () =>
  screen
    .getAllByRole('heading')
    .map(({ props }) => props.accessibilityLabel)
    .filter((label) => /, \d+$/.test(label ?? ''));

const agents = (...list: ReadonlyArray<unknown>) => {
  stub.agents = () => json(200, list);
};

const start = () => renderApp({ initialUrl: '/workspace', client: stubClient });
const restart = async () => {
  await cleanup();
  await start();
};
/** Lets a failed attempt's repeats run out, as their delays pass. */
const repeatsPass = () => pass(Duration.seconds(5));
/** Waits until the agent's row says that it stands in `group`, and returns the row. */
const row = (name: string, group: string) =>
  waitFor(() => {
    const shown = screen.getByTestId(`agent ${name}`);
    expect(shown.props.accessibilityLabel).toMatch(new RegExp(`^${name}, ${group}(\\.|$)`));
    return shown;
  });
/** In steps, each of which lets what it started end: one long step can end before the phone's stores have answered. */
const pass = async (duration: Duration.Duration) => {
  const step = Math.ceil(Duration.toMillis(duration) / 10);
  for (let left = Duration.toMillis(duration); left > 0; left -= step)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, step));
      await realWorkEnds();
    });
};
/** Waits until every list of the start is saved: one still on its way when the phone goes offline fails, and offers a try again. */
const listsSaved = async () => {
  const lists = [
    'agents',
    'tasks',
    'runtimes',
    'skills',
    'week',
    'members',
    'autopilots',
    'squads',
  ];
  const missing = async () => {
    const keys = await AsyncStorage.getAllKeys();
    return lists.filter((list) => !keys.some((key) => key.endsWith(`/${list}`)));
  };
  for (let turn = 0; turn < 50 && (await missing()).length > 0; turn += 1)
    await pass(Duration.millis(10));
  expect(await missing()).toEqual([]);
};
/** Waits until the agents have loaded again for the accepted connection, and the next reload need not wait its turn. */
const caughtUp = async () => {
  for (let turn = 0; turn < 50 && stub.agentRequests < 2; turn += 1)
    await pass(Duration.millis(10));
  expect(stub.agentRequests).toBe(2);
  await pass(loadPolicy.reloadSpacing);
};
const event = (type: string) => act(() => stub.sockets.at(-1)?.receive({ type }));
const controls = () => screen.queryAllByRole('button', { name: /refresh|try again/i });
const date = () => screen.queryByText(/^Saved (?!copies)/);

afterEach(async () => {
  vi.restoreAllMocks();
  await closeApp();
  // A time a test sets is then never ahead of the app's clock, which starts at the real time.
  vi.useRealTimers();
  await AsyncStorage.clear();
});

beforeEach(async () => {
  stub.agentRequests = 0;
  stub.offline = false;
  stub.failing = undefined;
  stub.live = 'accepted';
  stub.sockets = [];
  stub.agents = () => Effect.never;
  stub.tasks = () => json(200, []);
  stub.runtimes = [];
  await signedIn();
});

describe('the agents of the chosen workspace', () => {
  test('stand in a group, with no status beside the name and why one needs a person', async () => {
    agents(
      agent('Builder', { status: 'working' }),
      agent('Critic'),
      agent('Scout', { status: 'blocked' }),
      agent('Verifier', { status: 'error' }),
      agent('Lens', { runtime_availability: 'offline' }),
      agent('Sage', { status: 'dreaming' }),
    );
    stub.tasks = () => json(200, [task('one', 'Builder', 'running')]);
    await start();
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(await row('Critic', 'Idle')).toBeOnTheScreen();
    expect(await row('Lens', 'Idle')).toBeOnTheScreen();
    expect(await row('Sage', 'Idle')).toBeOnTheScreen();
    const scout = await row('Scout', 'Needs attention');
    expect(within(scout).getByText('Blocked')).toBeOnTheScreen();
    const verifier = await row('Verifier', 'Needs attention');
    expect(within(verifier).getByText('Stopped by an error')).toBeOnTheScreen();
    expect(screen.queryByText(/^(Offline|Unknown|Failed)$/)).not.toBeOnTheScreen();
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
    await screen.findByText(acme.name);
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
    // The first load, and the one after the connection was accepted.
    expect(stub.agentRequests).toBe(2);
  });

  test('a change arrives in its row and moves it to its group, with no word of a refresh', async () => {
    agents(agent('Builder'), agent('Critic'));
    await start();
    await row('Builder', 'Idle');
    await pass(dateDelay);

    // Slower than the busy delay, so a reload that showed itself would have.
    stub.agents = () =>
      Effect.delay(
        Effect.succeed(json(200, [agent('Critic'), agent('Builder', { status: 'working' })])),
        Duration.seconds(3),
      );
    stub.tasks = () => json(200, [task('one', 'Builder', 'running')]);
    await event('agent:status');
    await pass(Duration.seconds(2));
    expect(screen.queryByText('Refreshing…')).not.toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();

    await pass(Duration.seconds(2));
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(groups()).toEqual(['Working, 1', 'Idle, 1']);
    expect(screen.getAllByTestId(/^agent /).map((shown) => shown.props.testID)).toEqual([
      'agent Builder',
      'agent Critic',
    ]);
  });
});

describe('the groups', () => {
  const studio = { id: 'studio', daemon_id: 'd', name: 'Claude (studio)', runtime_mode: 'local' };
  const team = () => {
    agents(
      agent('Critic'),
      agent('Builder', { status: 'working', model: 'opus' }),
      agent('Tester', { runtime_id: 'studio', runtime_availability: 'offline', model: 'haiku' }),
    );
    stub.runtimes = [{ ...studio, provider: 'claude', status: 'offline' }];
    // Dated before the app starts, as its clock is read before it asks for them.
    const tasks = [
      task('1', 'Builder', 'running'),
      task('2', 'Tester', 'queued'),
      task('3', 'Tester', 'queued', { created_at: new Date().toISOString() }),
      { id: 7 },
    ];
    stub.tasks = () => json(200, tasks);
  };
  const order = () =>
    screen.getAllByTestId(/^agent (?!rows)/).map(({ props }) => props.testID as string);

  test('put who needs a person first, with why, then who works, with what', async () => {
    team();
    await start();
    await screen.findByText('APP-1 · Title of 1');
    expect(groups()).toEqual(['Needs attention, 1', 'Working, 1', 'Idle, 1']);
    expect(order()).toEqual(['agent Tester', 'agent Builder', 'agent Critic']);
    const tester = within(screen.getByTestId('agent Tester'));
    expect(tester.getByText('Runtime offline · 2 tasks waiting')).toBeOnTheScreen();
    expect(tester.getByText('38 min')).toBeOnTheScreen();
    // Only an agent whose tool is known names one.
    expect(tester.getByText('Claude')).toBeOnTheScreen();
    expect(screen.getAllByTestId('runtime-mark', { includeHiddenElements: true })).toHaveLength(1);

    // The time counts on while nothing loads.
    await pass(Duration.minutes(2));
    expect(within(screen.getByTestId('agent Builder')).getByText('14 min')).toBeOnTheScreen();
  });

  test('give what an agent is on, or why it needs a person, up to two lines, with a whole time on the first', async () => {
    //* Given
    team();

    //* When
    await start();
    await screen.findByText('APP-1 · Title of 1');

    //* Then
    const builder = within(screen.getByTestId('agent Builder'));
    const note = builder.getByText('APP-1 · Title of 1').parent;
    expect(note).toBe(builder.getByText('12 min').parent);
    expect(StyleSheet.flatten(note?.props.style).alignItems).toBe('flex-start');
    expect(builder.getByText('APP-1 · Title of 1').props.numberOfLines).toBe(2);
    expect(builder.getByText('12 min').props.numberOfLines).toBeUndefined();
    const tester = within(screen.getByTestId('agent Tester'));
    expect(tester.getByText('Runtime offline · 2 tasks waiting').props.numberOfLines).toBe(2);
  });

  test('come from the agents alone, with no task claimed, until the tasks load', async () => {
    team();
    stub.tasks = () => Effect.never;
    await start();
    await row('Builder', 'Working');
    expect(groups()).toEqual(['Working, 1', 'Idle, 2']);
    expect(screen.queryByText(/APP-|waiting/)).not.toBeOnTheScreen();
  });

  test('show at once on the next start, offline, and claim nothing live', async () => {
    team();
    await start();
    await screen.findByText('APP-1 · Title of 1');
    await listsSaved();

    stub.offline = true;
    await restart();
    await row('Builder', 'Working');
    // The first frame with rows already has each in its place.
    expect(groups()).toEqual(['Needs attention, 1', 'Working, 1', 'Idle, 1']);
    expect(screen.queryByText(/ min$|last known/)).not.toBeOnTheScreen();
    await repeatsPass();
    // The date above the rows says it once for all of them.
    expect(screen.queryByText(/ min$|last known/)).not.toBeOnTheScreen();
    expect(date()).toBeOnTheScreen();
  });

  test.each(['tasks', 'runtimes'])(
    'wait, with no row in a wrong one, until the saved %s are read',
    async (list) => {
      team();
      // As an owner gets them: only the computers tell that Tester's is offline.
      agents(agent('Builder', { status: 'working' }), agent('Tester', { runtime_id: 'studio' }));
      await start();
      await screen.findByText('APP-1 · Title of 1');
      stub.offline = true;
      await closeApp();
      const reached = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
        if (key.endsWith(`/${list}`)) {
          reached.resolve();
          await released.promise;
        }
        return (await AsyncStorage.multiGet([key]))[0]?.[1] ?? null;
      });

      await start();
      await reached.promise;
      await repeatsPass();
      expect(screen.queryAllByTestId(/^agent /)).toEqual([]);

      await act(async () => released.resolve());
      await row('Tester', 'Needs attention');
      expect(groups()).toEqual(['Needs attention, 1', 'Working, 1']);
    },
  );

  test.each([
    ['tasks', '/api/agent-task-snapshot'],
    ['computers', '/api/runtimes'],
  ])('are put right with nothing pressed when the %s failed to load at first', async (_, path) => {
    team();
    // As an owner gets them: only the computers tell that Tester's is offline.
    agents(agent('Builder', { status: 'working' }), agent('Tester', { runtime_id: 'studio' }));
    stub.failing = path;
    await start();
    await row('Tester', 'Idle');
    await repeatsPass();
    expect(groups()).toEqual(['Working, 1', 'Idle, 1']);

    stub.failing = undefined;
    await pass(loadPolicy.retry.first);
    expect(groups()).toEqual(['Needs attention, 1', 'Working, 1']);
  });

  test('drop the saved tasks, titles included, once the server refuses them', async () => {
    team();
    await start();
    await screen.findByText('APP-1 · Title of 1');

    stub.tasks = () => json(403, { error: 'no' });
    await event('task:queued');
    await repeatsPass();
    expect(screen.queryByText(/APP-|waiting/)).not.toBeOnTheScreen();
    expect(groups()).toEqual(['Working, 1', 'Idle, 2']);
  });

  test('stay as the agents tell them for a reader the server refuses, with no error', async () => {
    team();
    stub.tasks = () => json(403, { error: 'no' });
    await start();
    await row('Builder', 'Working');
    await repeatsPass();
    expect(groups()).toEqual(['Working, 1', 'Idle, 2']);
    expect(controls()).toHaveLength(0);
    expect(date()).not.toBeOnTheScreen();
  });
});

describe('the date of a saved copy', () => {
  test('stays away when a drop recovers within the short wait', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');
    await caughtUp();

    await act(() => stub.sockets.at(-1)?.drop());
    for (let waited = 0; waited < 8; waited++) {
      await pass(Duration.seconds(1));
      expect(date()).not.toBeOnTheScreen();
    }
    expect(stub.sockets).toHaveLength(2);
    expect(stub.agentRequests).toBe(3);
  });

  test('shows with nothing to press once live updates stay down, and goes when they are back', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');
    await listsSaved();
    await caughtUp();

    stub.offline = true;
    await act(() => stub.sockets.at(-1)?.drop());
    await pass(Duration.sum(parameters.pauseDelay, dateDelay));
    expect(date()).toBeOnTheScreen();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);

    stub.offline = false;
    agents(agent('Builder', { status: 'working' }));
    stub.tasks = () => json(200, [task('one', 'Builder', 'running')]);
    await pass(parameters.liveResumeBound);
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('shows with nothing to press when a reload gets no answer, while live updates still run', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');
    await caughtUp();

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
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    expect(await screen.findByText(/^Saved (?!copies)/)).toBeOnTheScreen();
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
    await caughtUp();

    stub.agents = () => json(401, {});
    await event('agent:status');
    await screen.findByText('Sign in again');
    await act(async () => navigation.goBack());
    expect(await screen.findByText(/^Saved (?!copies)/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);
  });
});

describe('a failed reload', () => {
  test('keeps the agents and shows their date with no banner, until the app’s next one succeeds', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');
    await caughtUp();

    stub.agents = (request) => transportFailure(request);
    await event('agent:status');
    await repeatsPass();
    expect(date()).toBeOnTheScreen();
    expect(screen.queryByText(/The server cannot be reached\./)).not.toBeOnTheScreen();
    // The connection bar's, the only one.
    expect(controls()).toHaveLength(1);
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();

    agents(agent('Builder', { status: 'working' }));
    stub.tasks = () => json(200, [task('one', 'Builder', 'running')]);
    await event('task:dispatch');
    await pass(loadPolicy.retry.first);
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('that times out shows the date, and never offers to sign in', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');
    await caughtUp();

    stub.agents = () => Effect.never;
    await event('agent:status');
    await pass(parameters.waitLimit);
    // The request can start a step after the event.
    await pass(Duration.seconds(1));
    expect(date()).toBeOnTheScreen();
    expect(controls()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeOnTheScreen();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
  });
});
