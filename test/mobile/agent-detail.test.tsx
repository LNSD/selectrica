/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { Layer } from 'effect';
import { Socket } from 'effect/socket';
import { AccessibilityInfo, Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { imageReply } from '../../src/client/test-images';
import { FakeSocket } from '../../src/client/test-socket';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { phoneFiles } from './file-system.setup';
import { press, record } from './helpers';
import { navigation, renderApp } from './render-app';
import { signedIn } from './signed-in';

// Only the transport and the phone's stores are replaced: the list, the pictures and the screens run as they ship.
const secret = 'Never mention project Heron.';
const instructions = ['First line.', 'Second line.', 'Third line.', secret].join('\n');
const builder = {
  id: 'builder',
  name: 'Builder',
  status: 'working',
  runtime_bound: true,
  description: 'Writes the code\nand ships it',
  avatar_url: '/api/agent-avatars/v1/7.png',
  created_at: '2026-12-03T10:00:00Z',
  model: 'opus',
  thinking_level: 'high',
  permission_mode: 'public_to',
  invocation_targets: [{ target_type: 'workspace', target_id: null }],
  skills: [
    { name: 'Review', enabled: true },
    { name: 'Retired', enabled: false },
  ],
  instructions,
};
const critic = {
  id: 'critic',
  name: 'Critic',
  status: 'idle',
  runtime_bound: true,
  avatar_url: 'emoji:🦊',
};
const guestEntry = {
  id: 'lens',
  name: 'Lens',
  status: '',
  runtime_bound: false,
  avatar_url: 'emoji:🐧',
  description: '',
  created_at: '',
  model: '',
  thinking_level: '',
  permission_mode: '',
  invocation_targets: [],
  skills: [],
  instructions: '',
};

const stub = {
  offline: false,
  workspaces: [] as ReadonlyArray<unknown>,
  agents: [] as ReadonlyArray<unknown>,
  image: (() => imageReply()) as Answer,
  api: [] as Array<string>,
  images: [] as Array<{ readonly url: string; readonly headers: Record<string, string> }>,
  sockets: [] as Array<FakeSocket>,
};
const stubClient = appClientLayer(
  (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('.png')) {
      stub.images.push({ url: request.url, headers: { ...request.headers } });
      return stub.offline ? transportFailure(request) : stub.image(request);
    }
    stub.api.push(pathname);
    if (stub.offline) return transportFailure(request);
    if (pathname === '/api/workspaces') return json(200, stub.workspaces);
    return pathname === '/api/agents' ? json(200, stub.agents) : json(404, {});
  },
  {
    sockets: Layer.succeed(Socket.WebSocketConstructor, (url: string) => {
      const socket = new FakeSocket(url);
      stub.sockets.push(socket);
      setTimeout(() => {
        if (stub.offline) return;
        socket.open();
        socket.receive({ type: 'auth_ack' });
      });
      return socket;
    }),
  },
);

const start = (initialUrl = '/workspace') => renderApp({ client: stubClient, initialUrl });
const restart = async () => {
  await cleanup();
  await start();
};
const pass = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));
/**
 * Lets the list and every picture, with each repeat of a failed load, end. In steps: the phone's stores answer in real
 * time, and one long step can end before they have.
 */
const settle = async () => {
  for (let second = 0; second < 10; second += 1) await pass(1_000);
};
const reload = async () => {
  await act(() => stub.sockets.at(-1)?.receive({ type: 'agent:status' }));
  await pass(1_500);
};
/** Drops the live connection, and waits until the next one is up and what it asks for has loaded. */
const reconnect = async () => {
  const before = stub.sockets.length;
  await act(() => stub.sockets.at(-1)?.drop());
  for (let waited = 0; waited < 60 && stub.sockets.length === before; waited += 1)
    await pass(1_000);
  expect(stub.sockets.length).toBeGreaterThan(before);
  await settle();
};

const row = (name: RegExp) => screen.findByRole('button', { name });
const open = async (name: RegExp) => {
  await userEvent.press(await row(name));
  await screen.findByTestId('agent-detail');
};
const detail = () => within(screen.getByTestId('agent-detail'));
type Part = Awaited<ReturnType<typeof row>>;
const imagesIn = (part: Part) => part.queryAll(({ type }) => /image/i.test(type));
const drawingsIn = (part: Part) => part.queryAll(({ type }) => /svg/i.test(type)).length;
const heldImages = () => [...phoneFiles.keys()].filter((uri) => uri.endsWith('/image'));
const storedText = async () => {
  const keys = await AsyncStorage.getAllKeys();
  return JSON.stringify(await AsyncStorage.multiGet(keys));
};

beforeEach(async () => {
  stub.offline = false;
  stub.workspaces = [{ id: 'a', name: 'Acme', slug: 'a' }];
  stub.agents = [builder, critic];
  stub.image = () => imageReply();
  stub.api = [];
  stub.images = [];
  stub.sockets = [];
  await signedIn();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup();
  await AsyncStorage.clear();
});

describe('an agent’s row', () => {
  test('is one button that says its name, status and description', async () => {
    await start();
    expect(await row(/^Builder, Working\. Writes the code and ships it$/)).toBeOnTheScreen();
    expect(await row(/^Critic, Idle$/)).toBeOnTheScreen();
  });

  test('shows the placeholder until its picture is drawn in the same circle', async () => {
    await start();
    const shown = await row(/^Builder/);
    const drawings = drawingsIn(shown);
    await settle();
    const [image] = imagesIn(await row(/^Builder/));
    expect(image?.props.source[0].uri).toBe(heldImages()[0]);
    expect(drawingsIn(await row(/^Builder/))).toBe(drawings);

    if (image !== undefined) await fireEvent(image, 'load');
    expect(drawingsIn(await row(/^Builder/))).toBe(drawings - 1);
  });

  test('offline after a restart, shows the picture the phone has, an emoji, and else the placeholder', async () => {
    stub.agents = [builder, critic, { ...critic, id: 'scout', name: 'Scout', avatar_url: null }];
    await start();
    await row(/^Builder/);
    await settle();

    stub.offline = true;
    await restart();
    await row(/^Builder/);
    await settle();
    expect(imagesIn(await row(/^Builder/))).toHaveLength(1);
    expect(
      within(await row(/^Critic/)).getByText('🦊', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(imagesIn(await row(/^Scout/))).toHaveLength(0);
    expect(screen.queryByText(/^Loading/)).not.toBeOnTheScreen();
  });

  test('keeps a long name and a long description to one line each', async () => {
    const [name, description] = [
      'Builder '.repeat(20).trim(),
      'Writes the code. '.repeat(20).trim(),
    ];
    stub.agents = [{ ...builder, name, description }];
    await start();
    const shown = within(await row(/^Builder/));
    expect(shown.getByText(name).props.numberOfLines).toBe(1);
    expect(shown.getByText(description).props.numberOfLines).toBe(1);
  });

  test('keeps its picture offline after the logo of the workspace has changed', async () => {
    const acme = { id: 'a', name: 'Acme', slug: 'a' };
    stub.workspaces = [{ ...acme, avatar_url: 'https://cdn.test/one.png' }];
    await start();
    await row(/^Builder/);
    await settle();
    expect(heldImages()).toHaveLength(2);

    stub.workspaces = [{ ...acme, avatar_url: 'https://cdn.test/two.png' }];
    await reconnect();
    expect(stub.images.map(({ url }) => url)).toContain('https://cdn.test/two.png');

    stub.offline = true;
    await restart();
    await row(/^Builder/);
    await settle();
    expect(imagesIn(await row(/^Builder/))).toHaveLength(1);
  });

  test('gets a picture that failed to load once the live connection is back', async () => {
    stub.image = () => new Response(null, { status: 404 });
    await start();
    await row(/^Builder/);
    await settle();
    expect(imagesIn(await row(/^Builder/))).toHaveLength(0);

    stub.image = () => imageReply();
    await reconnect();
    expect(imagesIn(await row(/^Builder/))).toHaveLength(1);
  });

  test('has its picture asked for with nothing of the app, on the person’s own server or another', async () => {
    stub.agents = [builder, { ...critic, avatar_url: 'https://cdn.test/critic.png' }];
    await start();
    await row(/^Builder/);
    await settle();
    expect(stub.images.map(({ url }) => url)).toEqual([
      `${testServerUrl}/api/agent-avatars/v1/7.png`,
      'https://cdn.test/critic.png',
    ]);
    for (const { headers } of stub.images) expect(headers).toEqual({ 'cache-control': 'no-store' });
  });
});

describe('an agent’s detail', () => {
  const expectWhole = () => {
    expect(detail().getByRole('heading', { name: 'Builder, Working' })).toBeOnTheScreen();
    expect(detail().getByText('Writes the code\nand ships it')).toBeOnTheScreen();
    for (const property of ['Model, opus', 'Thinking, High', 'Access, Everyone in the workspace'])
      expect(detail().getByLabelText(property)).toBeOnTheScreen();
    expect(detail().getByLabelText(/^Created, .*2026/)).toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Skills' })).toBeOnTheScreen();
    expect(detail().getByText('Review')).toBeOnTheScreen();
    expect(detail().queryByText('Retired')).not.toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Instructions' })).toBeOnTheScreen();
  };

  test('opens whole from its row with no request, online', async () => {
    await start();
    await row(/^Builder/);
    await settle();
    const before = [stub.api.length, stub.images.length];

    await open(/^Builder/);
    expectWhole();
    await settle();
    expect([stub.api.length, stub.images.length]).toEqual(before);
  });

  test('opens whole offline after a restart, with the date of the list', async () => {
    await start();
    await row(/^Builder/);
    await settle();

    stub.offline = true;
    await restart();
    await row(/^Builder/);
    await settle();
    await open(/^Builder/);
    expectWhole();
    expect(detail().getByText(/^Updated /)).toBeOnTheScreen();
  });

  test('shows the rest of long instructions once asked', async () => {
    await start();
    await open(/^Builder/);
    expect(detail().getByText(instructions).props.numberOfLines).toBe(3);

    await press('Show all');
    expect(detail().getByText(instructions).props.numberOfLines).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
  });

  test('shows very long instructions to their last word once asked', async () => {
    const long = `${'Work carefully. '.repeat(200)}The end.`;
    stub.agents = [{ ...builder, instructions: long }];
    await start();
    await open(/^Builder/);
    expect(detail().queryByText(long)).not.toBeOnTheScreen();

    await press('Show all');
    expect(detail().getByText(long)).toBeOnTheScreen();
  });

  test('shows a guest the avatar and the name, and nothing as not set', async () => {
    stub.agents = [guestEntry];
    await start();
    await open(/^Lens/);
    expect(detail().getByRole('heading', { name: 'Lens' })).toBeOnTheScreen();
    expect(detail().getByText('🐧', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(
      detail().queryByText(/Model|Access|Created|Skills|Instructions|Not set|Unknown/),
    ).not.toBeOnTheScreen();
  });

  test('says which values are empty', async () => {
    stub.agents = [{ ...builder, model: '', skills: [], instructions: '' }];
    await start();
    await open(/^Builder/);
    expect(detail().getByLabelText('Model, Not set')).toBeOnTheScreen();
    expect(detail().getByText('No skills')).toBeOnTheScreen();
    expect(detail().getByText('No instructions')).toBeOnTheScreen();
  });

  test('follows the list while it is open', async () => {
    await start();
    await open(/^Builder/);
    await pass(100);

    stub.agents = [{ ...builder, status: 'idle' }, critic];
    await reload();
    expect(detail().getByRole('heading', { name: 'Builder, Idle' })).toBeOnTheScreen();
  });

  test('of an agent that leaves the list stays, says so once, and goes back when asked', async () => {
    await start();
    await open(/^Builder/);
    await pass(100);

    stub.agents = [critic];
    await reload();
    expect(navigation.getCurrentRoute()?.name).toBe('Agent');
    expect(detail().getByRole('heading', { name: 'Builder, Working' })).toBeOnTheScreen();
    expect(detail().getAllByText('This agent is no longer in the workspace.')).toHaveLength(1);
    expect(detail().queryByText('Skills')).not.toBeOnTheScreen();

    await press('Back to agents');
    expect(navigation.getCurrentRoute()?.name).toBe('Agents');
    expect(await row(/^Critic/)).toBeOnTheScreen();
  });

  test('says the agent is gone when the only workspace is lost, and goes back when asked', async () => {
    await start();
    await open(/^Builder/);
    await settle();

    stub.workspaces = [];
    await act(() => stub.sockets.at(-1)?.drop());
    await settle();
    expect(detail().getByRole('heading', { name: 'Builder, Working' })).toBeOnTheScreen();
    expect(detail().getAllByText('This agent is no longer in the workspace.')).toHaveLength(1);

    await press('Back to agents');
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
  });

  test('opened by a link with no workspace says so instead of nothing', async () => {
    stub.workspaces = [];
    await start('/workspace/agent/builder');
    expect(await screen.findByText('This agent is no longer in the workspace.')).toBeOnTheScreen();
  });

  test('opened by a link before any workspace has loaded says why, and tries again', async () => {
    stub.offline = true;
    await start('/workspace/agent/builder');
    await settle();
    expect(screen.queryByText('This agent is no longer in the workspace.')).not.toBeOnTheScreen();

    stub.offline = false;
    await press('Try again');
    await settle();
    expect(detail().getByRole('heading', { name: 'Builder, Working' })).toBeOnTheScreen();
  });

  test('does not say an agent is gone when the list has an entry it cannot read', async () => {
    await start();
    await open(/^Builder/);
    await pass(100);

    stub.agents = [critic, { id: 7 }];
    await reload();
    expect(screen.queryByText('This agent is no longer in the workspace.')).not.toBeOnTheScreen();
    expect(screen.getByText(/^This agent could not be shown/)).toBeOnTheScreen();
  });

  test('opened by a link has the agents behind its way back', async () => {
    await start('/workspace/agent/nobody');
    expect(await screen.findByText('This agent is no longer in the workspace.')).toBeOnTheScreen();
    await press('Back to agents');
    expect(await row(/^Critic/)).toBeOnTheScreen();
  });

  test('gives a screen reader its row back once the list has returned', async () => {
    const focus = vi
      .spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
      .mockImplementation(() => {});
    await start();
    // The renderer runs no transition, so the test says when the screen of the list has appeared.
    const listAppears = async () => fireEvent(await row(/^Critic/), 'appear');
    await listAppears();
    await open(/^Critic/);
    expect(focus).not.toHaveBeenCalled();

    await act(() => navigation.goBack());
    await listAppears();
    await listAppears();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    // Only the name of the row is compared: a failure cannot print a whole row.
    expect(focus.mock.calls[0]?.[0]).toHaveProperty('props.testID', 'agent Critic');
  });
});

describe('a list saved by the build before details', () => {
  const saveEarlier = async (agents: ReadonlyArray<unknown>) => {
    await start();
    await row(/^Builder/);
    await settle();
    await cleanup();
    const key = (await AsyncStorage.getAllKeys()).find((name) => name.endsWith('/agents'));
    if (key === undefined) throw new Error('no copy of the agents');
    await AsyncStorage.setItem(
      key,
      record({ agents, unreadable: 0, loadedAt: Date.parse('2026-12-20T10:00:00Z') }),
    );
    stub.offline = true;
  };

  test('opens offline with its rows, and an agent with its name and status', async () => {
    await saveEarlier([
      { id: 'old', name: 'Old hand', status: 'working', availability: 'online', bound: true },
      { id: 'other', name: 'Other', status: 'idle', bound: true },
    ]);
    await start();
    expect(await row(/^Old hand, Working$/)).toBeOnTheScreen();
    expect(await row(/^Other, Idle$/)).toBeOnTheScreen();

    await open(/^Old hand/);
    expect(detail().getByRole('heading', { name: 'Old hand, Working' })).toBeOnTheScreen();
    expect(
      detail().queryByText(/Model|Access|Created|Skills|Instructions|Not set/),
    ).not.toBeOnTheScreen();
  });

  test('that left its instructions out says they are not on this phone', async () => {
    await saveEarlier([
      {
        id: 'old',
        name: 'Old hand',
        status: 'idle',
        bound: true,
        instructions: { _tag: 'LeftOut' },
      },
    ]);
    await start();
    await open(/^Old hand/);
    expect(detail().getByText(/^The instructions are not saved on this phone/)).toBeOnTheScreen();
  });
});

test('signing out leaves neither instructions nor a picture on the phone', async () => {
  vi.spyOn(Alert, 'alert').mockImplementation((_title, _body, buttons) =>
    buttons?.find((button) => button.style === 'destructive')?.onPress?.(),
  );
  await start();
  await row(/^Builder/);
  await settle();
  expect(await storedText()).toContain('Heron');
  expect(await storedText()).not.toContain('agent-avatars');
  expect(heldImages()).toHaveLength(1);

  await act(() => navigation.goBack());
  await press(/^Settings/);
  await press('Sign out');
  await screen.findByText(`Sign in to ${testServerUrl}`);
  expect(await storedText()).not.toContain('Heron');
  expect(heldImages()).toEqual([]);
});
