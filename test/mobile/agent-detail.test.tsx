/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { Effect, Layer } from 'effect';
import { Socket } from 'effect/socket';
import { Directory, File, Paths } from 'expo-file-system';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { timeOrDayAndTime } from '../../src/app/when';
import { imageReply } from '../../src/client/test-images';
import { FakeSocket } from '../../src/client/test-socket';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { colorsOf } from '../../src/design/palette';
import { phoneFiles } from './file-system.setup';
import { openAccount, press, record, signOut, textsIn } from './helpers';
import { closeApp, navigation, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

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
  /** Refused, unless a test is about what the agents work on. */
  tasks: (() => json(403, {})) as Answer,
  runtimes: [] as unknown,
  /** Refused, unless a test is about how the agents have been doing. */
  activity: (() => json(403, {})) as Answer,
  runs: (() => json(403, {})) as Answer,
  /** One agent alone, which a page asks for only when the list leaves its instructions out. */
  agent: (() => json(404, {})) as Answer,
  members: [] as ReadonlyArray<unknown>,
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
    if (pathname === '/api/agent-task-snapshot') return stub.tasks(request);
    if (pathname === '/api/runtimes') return json(200, stub.runtimes);
    if (pathname === '/api/skills') return json(200, []);
    if (pathname === '/api/agent-activity-30d') return stub.activity(request);
    if (/^\/api\/agents\/[^/]+\/tasks$/.test(pathname)) return stub.runs(request);
    if (/^\/api\/agents\/[^/]+$/.test(pathname)) return stub.agent(request);
    if (pathname === '/api/workspaces/a/members') return json(200, stub.members);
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
/** How many lines a row has beside its avatar, an empty one included. */
const linesIn = (shown: Part) => {
  const name = shown
    .queryAll(({ type }) => type === 'RCTText')
    .find(({ children }) => children.includes(shown.props.testID.replace('agent ', '')));
  return name?.parent?.parent?.children.length;
};
const heldImages = () => [...phoneFiles.keys()].filter((uri) => uri.endsWith('/image'));
const storedText = async () => {
  const keys = await AsyncStorage.getAllKeys();
  return JSON.stringify(await AsyncStorage.multiGet(keys));
};

beforeEach(async () => {
  stub.offline = false;
  stub.workspaces = [{ id: 'a', name: 'Acme', slug: 'a' }];
  stub.agents = [builder, critic];
  stub.tasks = () => json(403, {});
  stub.runtimes = [];
  stub.activity = () => json(403, {});
  stub.runs = () => json(403, {});
  stub.agent = () => json(404, {});
  stub.members = [];
  stub.image = () => imageReply();
  stub.api = [];
  stub.images = [];
  stub.sockets = [];
  await signedIn();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeApp();
  // A time a test sets is then never ahead of the app's clock, which starts at the real time.
  vi.useRealTimers();
  await AsyncStorage.clear();
});

describe('an agent’s row', () => {
  test('shows its name, model and effort, and neither its description nor a status beside its group’s', async () => {
    await start();
    const shown = await row(/^Builder, Working\. opus, High effort$/);
    expect(textsIn(shown)).toEqual(['Builder', 'opus', '·', 'High']);
  });

  test.each([
    ['no effort', { thinking_level: '' }, ['Builder', 'opus']],
    ['no model', { model: '' }, ['Builder', 'High effort']],
    ['neither', { model: '', thinking_level: '' }, ['Builder']],
  ])('with %s leaves it out, with nothing in its place', async (_, fields, texts) => {
    stub.agents = [{ ...builder, ...fields }];
    await start();
    const shown = await row(/^Builder/);
    expect(textsIn(shown)).toEqual(texts);
    expect(linesIn(shown)).toBe(texts.length);
  });

  test('of a guest’s reduced entry has one line', async () => {
    stub.agents = [guestEntry];
    await start();
    const shown = await row(/^Lens, Idle$/);
    expect(textsIn(shown)).toEqual(['🐧', 'Lens']);
    expect(linesIn(shown)).toBe(1);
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

  test('keeps a long name and a long model to one line each', async () => {
    const [name, model] = ['Builder '.repeat(20).trim(), 'model-'.repeat(20)];
    stub.agents = [{ ...builder, name, model }];
    await start();
    const shown = within(await row(/^Builder/));
    expect(shown.getByText(name).props.numberOfLines).toBe(1);
    expect(shown.getByText(model).props.numberOfLines).toBe(1);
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

  // The path is written out: an update that looks elsewhere loses what the phone already holds.
  test('offline after an update, shows the picture an earlier version of the app saved', async () => {
    await start();
    await row(/^Builder/);
    await settle();
    await cleanup();
    for (const item of new Directory(Paths.document).list()) item.delete();
    const saved = new Directory(
      Paths.document,
      'logos-1/e0',
      testAccount.id,
      'a/agents/builder/saved',
    );
    saved.create({ intermediates: true });
    new File(saved, 'image').writeSync(new Uint8Array([1]));
    new File(saved, 'address').writeSync(builder.avatar_url);

    stub.offline = true;
    await start();
    await row(/^Builder/);
    await settle();
    const [image] = imagesIn(await row(/^Builder/));
    expect(image?.props.source[0].uri).toBe(new File(saved, 'image').uri);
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
    expect(detail().getByText('opus')).toBeOnTheScreen();
    expect(detail().getByText('High effort')).toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'About' })).toBeOnTheScreen();
    expect(detail().getByLabelText('Access, Everyone in the workspace')).toBeOnTheScreen();
    expect(detail().queryByText('Created')).not.toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Skills' })).toBeOnTheScreen();
    expect(detail().getByText('1 on · 1 off')).toBeOnTheScreen();
    expect(detail().getByText('Review')).toBeOnTheScreen();
    expect(detail().getByText('Retired')).toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Instructions' })).toBeOnTheScreen();
  };

  test('opens whole from its row and asks for its recent work alone, online', async () => {
    await start();
    await row(/^Builder/);
    await settle();
    const [sent, images] = [stub.api.length, stub.images.length];

    await open(/^Builder/);
    expectWhole();
    await settle();
    expect(stub.api.slice(sent)).toEqual(['/api/agents/builder/tasks']);
    expect(stub.images).toHaveLength(images);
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
    expect(detail().getByText(/^Saved /)).toBeOnTheScreen();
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
    stub.members = [{ user_id: 'dana', name: 'Dana Reyes' }];
    await start();
    await open(/^Lens/);
    await settle();
    expect(stub.api).not.toContain('/api/agents/lens/tasks');
    expect(detail().getByRole('heading', { name: 'Lens' })).toBeOnTheScreen();
    expect(detail().getByText('🐧', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(textsIn(screen.getByTestId('agent-detail'))).toEqual(['🐧', 'Lens']);
  });

  test.each([
    ['no effort', { thinking_level: '' }, ['opus']],
    ['no model', { model: '' }, ['High effort']],
    ['neither', { model: '', thinking_level: '' }, []],
  ])('with %s shows no chip for it', async (_, fields, chips) => {
    stub.agents = [{ ...builder, ...fields }];
    await start();
    await open(/^Builder/);
    await settle();
    const texts = textsIn(screen.getByTestId('agent-detail'));
    expect(texts.slice(0, texts.indexOf('About'))).toEqual([
      'Builder',
      'Working',
      ...chips,
      'Writes the code\nand ships it',
    ]);
  });

  test('shows a long name, a long model and a long skill whole', async () => {
    const [name, model, skill] = [
      'Builder '.repeat(20).trim(),
      'model-'.repeat(20),
      'skill-'.repeat(20),
    ];
    stub.agents = [{ ...builder, name, model, skills: [{ name: skill, enabled: true }] }];
    await start();
    await open(/^Builder/);
    for (const text of [name, model, skill])
      expect(detail().getByText(text).props.numberOfLines).toBeUndefined();
  });

  test('shows every skill under the setup, with their count', async () => {
    const skills = ['Review', 'Deploy', 'Triage'].map((name) => ({ name, enabled: true }));
    stub.agents = [{ ...builder, skills }];
    await start();
    await open(/^Builder/);
    const texts = textsIn(screen.getByTestId('agent-detail'));
    expect(texts.slice(texts.indexOf('Skills'), texts.indexOf('Instructions'))).toEqual([
      'Skills',
      '3',
      'Review',
      'Deploy',
      'Triage',
    ]);
  });

  test('says that there are no skills and no instructions', async () => {
    stub.agents = [{ ...builder, skills: [], instructions: '' }];
    await start();
    await open(/^Builder/);
    // A row each, and no section with only that in it.
    expect(detail().getByLabelText('Skills, None')).toBeOnTheScreen();
    expect(detail().getByLabelText('Instructions, None')).toBeOnTheScreen();
    expect(detail().queryByRole('heading', { name: /^(Skills|Instructions)$/ })).toBeNull();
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
    expect(navigation.getCurrentRoute()?.name).toBe('Agents');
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

describe('the instructions of an agent whose list leaves them out', () => {
  const { instructions: _, ...listed } = builder;
  const alone = '/api/agents/builder';
  const asked = () => stub.api.filter((path) => path === alone).length;
  const notYet = /^The instructions are not on this phone yet/;
  const givesInstructions = (text: string) => () => json(200, { ...builder, instructions: text });

  beforeEach(() => {
    stub.agents = [listed, critic];
    stub.agent = givesInstructions(instructions);
  });

  test('are read when its page opens, and for no other agent', async () => {
    await start();
    await row(/^Builder/);
    await settle();
    expect(stub.api.filter((path) => /^\/api\/agents\/[^/]+$/.test(path))).toEqual([]);

    await open(/^Builder/);
    await settle();
    expect(detail().getByText(instructions)).toBeOnTheScreen();
    expect(stub.api.filter((path) => /^\/api\/agents\/[^/]+$/.test(path))).toEqual([alone]);
  });

  test('stay through a reload of the list and a restart offline, dated by when they were read', async () => {
    await start();
    await row(/^Builder/);
    // From the start of a minute, so the read and what is compared with it fall in the same one.
    vi.setSystemTime(Math.ceil(Date.now() / 60_000) * 60_000);
    await open(/^Builder/);
    await settle();
    const readAt = Date.now();
    expect(asked()).toBe(1);
    await act(() => navigation.goBack());

    // The list loads again three hours later, with the page closed.
    vi.setSystemTime(readAt + 3 * 60 * 60_000);
    await reload();
    await settle();
    expect(asked()).toBe(1);

    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText(instructions)).toBeOnTheScreen();
    expect(detail().getByText(`Saved ${timeOrDayAndTime(readAt, Date.now())}`)).toBeOnTheScreen();
  });

  test('offline before the page was ever opened, are said not to be there yet, and load on return', async () => {
    await start();
    await row(/^Builder/);
    await settle();
    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    expect(detail().getByRole('heading', { name: 'Instructions' })).toBeOnTheScreen();
    expect(detail().getByText(notYet)).toBeOnTheScreen();

    stub.offline = false;
    for (let waited = 0; waited < 6; waited += 1) await settle();
    expect(detail().getByText(instructions)).toBeOnTheScreen();
    expect(detail().queryByText(notYet)).not.toBeOnTheScreen();
  });

  test('can be scrolled clear of the notice that the phone is offline', async () => {
    await start();
    await open(/^Builder/);
    await settle();
    const room = () =>
      StyleSheet.flatten(screen.getByTestId('agent-detail').props.contentContainerStyle)
        .paddingBottom;
    const before = room();

    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    await fireEvent.layout(screen.getByTestId('connection-bar'), { width: 336, height: 40 });
    expect(room()).toBeGreaterThanOrEqual(before + 40);
  });

  test('are said to be none when none are set, offline too', async () => {
    stub.agent = givesInstructions('');
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getByLabelText('Instructions, None')).toBeOnTheScreen();

    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    expect(detail().getByLabelText('Instructions, None')).toBeOnTheScreen();
    expect(detail().queryByText(notYet)).not.toBeOnTheScreen();
  });

  test('say why they could not be read, and are read when asked again', async () => {
    stub.agent = () => json(500, {});
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText('Couldn’t load the instructions.')).toBeOnTheScreen();

    stub.agent = givesInstructions(instructions);
    await userEvent.press(detail().getByRole('button', { name: 'Try again' }));
    await settle();
    expect(detail().getByText(instructions)).toBeOnTheScreen();
  });

  test('stay when a later read of them fails, which says so, until it is tried again', async () => {
    await start();
    await open(/^Builder/);
    await settle();
    await act(() => navigation.goBack());

    stub.agent = () => json(500, {});
    await open(/^Builder/);
    await settle();
    expect(detail().getByText(instructions)).toBeOnTheScreen();
    expect(detail().getByText('Couldn’t update the instructions.')).toBeOnTheScreen();
    expect(detail().getByText(/^Saved /)).toBeOnTheScreen();

    stub.agent = givesInstructions('Work faster.');
    await userEvent.press(detail().getByRole('button', { name: 'Try again' }));
    await settle();
    expect(detail().getByText('Work faster.')).toBeOnTheScreen();
    expect(detail().queryByText('Couldn’t update the instructions.')).not.toBeOnTheScreen();
  });

  test('too long to keep are read again online after a restart', async () => {
    stub.agent = givesInstructions(`Start of long text. ${'x'.repeat(600_000)}`);
    await start();
    await open(/^Builder/);
    await settle();
    expect(await storedText()).toContain('LeftOut');
    expect(await storedText()).not.toContain('Start of long text');

    await restart();
    const before = asked();
    await open(/^Builder/);
    await settle();
    expect(asked()).toBe(before + 1);
    expect(detail().getByText(/^Start of long text/)).toBeOnTheScreen();
    expect(detail().queryByText(/^The instructions are not saved/)).not.toBeOnTheScreen();
  });

  test('follow a change while the page is open', async () => {
    await start();
    await open(/^Builder/);
    await settle();

    stub.agent = givesInstructions('Work faster.');
    await act(() =>
      stub.sockets.at(-1)?.receive({ type: 'agent:status', payload: { agent: { id: 'critic' } } }),
    );
    await settle();
    expect(asked()).toBe(1);
    await act(() =>
      stub.sockets.at(-1)?.receive({ type: 'agent:status', payload: { agent: { id: 'builder' } } }),
    );
    await settle();
    expect(detail().getByText('Work faster.')).toBeOnTheScreen();
  });

  test('leave the phone with an agent that leaves the list', async () => {
    await start();
    await open(/^Builder/);
    await settle();
    expect(await storedText()).toContain('Heron');

    stub.agents = [critic];
    await reload();
    await settle();
    expect(await storedText()).not.toContain('Heron');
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
    await settle();
    expect(detail().getByRole('heading', { name: 'Old hand, Working' })).toBeOnTheScreen();
    expect(
      detail().queryByText(/effort|About|Owner|At once|Access|Created|Skills|Not set/),
    ).not.toBeOnTheScreen();
    expect(detail().getByText(/^The instructions are not on this phone yet/)).toBeOnTheScreen();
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
  await start();
  await row(/^Builder/);
  await settle();
  expect(await storedText()).toContain('Heron');
  expect(await storedText()).not.toContain('agent-avatars');
  expect(heldImages()).toHaveLength(1);

  await act(() => navigation.navigate('Places', undefined, { pop: true }));
  await openAccount();
  await signOut();
  await screen.findByText('Multica Cloud');
  expect(await storedText()).not.toContain('Heron');
  expect(heldImages()).toEqual([]);
});

describe('what an agent is doing now', () => {
  // Counted from the start of the test, not from each request, which the page's own clock can be behind.
  let started = 0;
  beforeEach(() => {
    started = Date.now();
  });
  const minutes = (ago: number) => new Date(started - ago * 60_000).toISOString();
  const task = (number: number, status: string, fields: Record<string, unknown> = {}) => ({
    id: `task-${number}`,
    agent_id: 'builder',
    status,
    issue_id: `issue-${number}`,
    issue_identifier: `APP-${number}`,
    issue_title: `Title ${number}`,
    created_at: minutes(38),
    started_at: status === 'running' ? minutes(12) : null,
    ...fields,
  });
  const studio = (status: string) => ({
    id: 'studio',
    daemon_id: 'd',
    name: 'Claude (studio)',
    runtime_mode: 'local',
    provider: 'claude',
    status,
    last_seen_at: minutes(39),
  });
  const placed = { ...builder, runtime_id: 'studio' };
  /** What the page says from its description to the end of Now. */
  const between = () => {
    const texts = textsIn(screen.getByTestId('agent-detail'));
    const rest = texts.slice(texts.indexOf('Writes the code\nand ships it') + 1);
    // How it has been doing comes between Now and About, for a reader the phone does not know to be refused.
    return rest.slice(
      0,
      rest.findIndex((text) =>
        /^(\d+ runs? in|No runs in|The runs in|Recent work|About)/.test(text),
      ),
    );
  };

  test('comes after the description, what runs before what waits, with its computer in About', async () => {
    stub.agents = [placed];
    stub.runtimes = [studio('online')];
    stub.tasks = () =>
      json(200, [
        task(2, 'queued'),
        task(1, 'running'),
        task(3, 'running', { issue_id: null, restricted: true, issue_title: '', kind: 'comment' }),
        task(4, 'running', { agent_id: 'critic' }),
        task(5, 'completed'),
      ]);
    await start();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual([
      'Now',
      ...['APP-1', 'Title 1', 'Running · started 12 min ago'],
      ...['Work in a private project', 'Running · started 12 min ago'],
      ...['APP-2', 'Title 2', 'Waiting 38 min'],
    ]);
    expect(detail().getByLabelText('Runtime, Claude · studio · Online')).toBeOnTheScreen();
    // The tool is named apart from the model.
    expect(detail().getByText('Claude')).toBeOnTheScreen();
  });

  test('has a notice over it that says why the agent waits and what ends it', async () => {
    stub.agents = [{ ...placed, status: 'idle', runtime_availability: 'offline' }];
    stub.runtimes = [studio('offline')];
    stub.tasks = () => json(200, [task(1, 'queued'), task(2, 'queued')]);
    await start();
    await open(/^Builder/);
    await settle();
    const [title, body, heading, first] = between();
    expect(title).toMatch(/^studio offline since /);
    expect(body).toBe('Its tasks start when it is back online.');
    expect([heading, first]).toEqual(['Now', 'APP-1']);
    expect(
      detail().getByRole('heading', { name: 'Builder, Waiting for its computer' }),
    ).toBeOnTheScreen();
    expect(detail().queryByText('Idle')).not.toBeOnTheScreen();
    // The computer is named once by the notice, and once where About says what the agent runs on.
    expect(detail().getAllByText(/studio/)).toHaveLength(2);
  });

  test('says that a task could not be shown, never that nothing runs', async () => {
    stub.tasks = () => json(200, [{ id: 7 }]);
    await start();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual([
      'Now',
      'Some work in this workspace could not be shown. It may be this agent’s.',
    ]);
  });

  test('lists a task in a state the app does not know', async () => {
    stub.tasks = () => json(200, [task(1, 'paused')]);
    await start();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual(['Now', 'APP-1', 'Title 1', 'Unknown state · created 38 min ago']);
  });

  test('is absent for a guest, whose empty reply does not say that nothing runs', async () => {
    stub.agents = [guestEntry];
    stub.tasks = () => json(200, []);
    await start();
    await open(/^Lens/);
    await settle();
    expect(detail().queryByText('Now')).not.toBeOnTheScreen();
    expect(detail().queryByText(/^Nothing/)).not.toBeOnTheScreen();
  });

  test('says in one line that nothing runs or waits', async () => {
    stub.tasks = () => json(200, []);
    await start();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual(['Now', 'Nothing running or waiting.']);
  });

  test('counts the waiting tasks past the first five', async () => {
    stub.tasks = () =>
      json(
        200,
        [1, 2, 3, 4, 5, 6, 7].map((number) => task(number, 'queued')),
      );
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getAllByText(/^APP-/)).toHaveLength(5);
    expect(detail().getByText('+2 more waiting')).toBeOnTheScreen();
  });

  test('loads, fails and is tried again apart from the rest of the page', async () => {
    let answer: Answer = () => Effect.never;
    stub.tasks = (request) => answer(request);
    await start();
    await open(/^Builder/);
    expect(detail().getByLabelText('Loading what it is doing now…')).toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Instructions' })).toBeOnTheScreen();

    answer = () => json(500, {});
    await cleanup();
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText('Couldn’t load what it is doing now.')).toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Instructions' })).toBeOnTheScreen();
    const lists = stub.api.filter((path) => path === '/api/agents').length;

    answer = () => json(200, [task(1, 'running')]);
    await userEvent.press(detail().getByRole('button', { name: 'Try again' }));
    await settle();
    expect(detail().getByText('Running · started 12 min ago')).toBeOnTheScreen();
    expect(stub.api.filter((path) => path === '/api/agents')).toHaveLength(lists);
  });

  test('offline after a restart, says how it stood and when, and claims nothing live', async () => {
    stub.agents = [placed];
    stub.runtimes = [studio('online')];
    stub.tasks = () => json(200, [task(1, 'running')]);
    await start();
    await row(/^Builder/);
    await settle();

    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual(['Now', 'APP-1', 'Title 1', 'Running']);
    expect(detail().getByLabelText('Runtime, Claude · studio · Online')).toBeOnTheScreen();
    // Once for the page, over all of it.
    expect(detail().getAllByText(/^saved |last known|when last updated/i)).toHaveLength(1);
  });

  test('offline after a restart, has a notice that says how the agent stood', async () => {
    stub.agents = [{ ...placed, status: 'idle' }];
    stub.runtimes = [studio('offline')];
    stub.tasks = () => json(200, [task(1, 'queued'), task(2, 'queued')]);
    await start();
    await row(/^Builder/);
    await settle();

    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    expect(between().slice(0, 2)).toEqual([
      'studio offline',
      'Its tasks start when it is back online.',
    ]);
  });

  test('offline three hours after nothing ran, says so of then, with the time it was saved', async () => {
    stub.tasks = () => json(200, []);
    await start();
    await row(/^Builder/);
    await settle();
    stub.offline = true;
    await closeApp();
    const loadedAt = Date.now() - 3 * 60 * 60_000;
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.endsWith('/tasks'));
    expect(keys).toHaveLength(1);
    await AsyncStorage.setItem(keys[0] ?? '', record({ tasks: [], unreadable: 0, loadedAt }));

    await start();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual(['Now', 'Nothing running or waiting.']);
    // The oldest of what the page shows dates it.
    expect(detail().getByText(`Saved ${timeOrDayAndTime(loadedAt, Date.now())}`)).toBeOnTheScreen();
  });

  test('offline with nothing saved of it, says so in one line beside the saved rest', async () => {
    stub.tasks = () => Effect.never;
    await start();
    await row(/^Builder/);
    await pass(1_000);

    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual([
      'Now',
      'Not saved on this phone. It shows here when you are back online.',
    ]);
    expect(detail().getByRole('heading', { name: 'Instructions' })).toBeOnTheScreen();
  });

  test('is absent, with no error, for a reader the server refuses', async () => {
    await start();
    await open(/^Builder/);
    await settle();
    expect(between()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
  });

  test('leaves no issue title on the phone after a sign-out', async () => {
    stub.tasks = () => json(200, [task(1, 'running')]);
    await start();
    await row(/^Builder/);
    await settle();
    expect(await storedText()).toContain('Title 1');

    await act(() => navigation.navigate('Places', undefined, { pop: true }));
    await openAccount();
    await signOut();
    await settle();
    expect(await storedText()).not.toContain('Title 1');
  });
});

describe('how an agent has been doing', () => {
  const hours = (ago: number) => new Date(Date.now() - ago * 3_600_000).toISOString();
  const today = () => `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;
  const day = (fields: Record<string, unknown> = {}) => ({
    agent_id: 'builder',
    bucket_at: today(),
    task_count: 42,
    completed_count: 38,
    failed_count: 2,
    cancelled_count: 2,
    duration_ms: 40 * 480_000,
    duration_count: 40,
    ...fields,
  });
  /** A run that ended a minute more than `ago` hours ago, after six minutes. */
  const run = (name: string, ago: number, fields: Record<string, unknown> = {}) => ({
    id: `run-${name}`,
    agent_id: 'builder',
    status: 'completed',
    issue_id: '',
    kind: 'comment',
    trigger_summary: `Do ${name}`,
    created_at: hours(ago + 7 / 60),
    started_at: hours(ago + 7 / 60),
    completed_at: hours(ago + 1 / 60),
    ...fields,
  });
  const failed = {
    status: 'failed',
    failure_reason: 'runtime_offline',
    error: 'raw server text',
  };
  /** What the page says of a part, from its heading to the next one. */
  const under = (heading: string, next: string) => {
    const texts = textsIn(screen.getByTestId('agent-detail'));
    return texts.slice(texts.indexOf(heading) + 1, texts.indexOf(next));
  };
  const recent = () => under('Recent work', 'About');
  const bars = () => detail().queryByRole('img', { name: /^Runs on each of the last 7 days/ });
  const nowEnds = 'Nothing running or waiting.';

  beforeEach(() => {
    stub.tasks = () => json(200, []);
    stub.activity = () => json(200, [day()]);
    stub.runs = () =>
      json(200, [run('one', 2), run('two', 5), run('three', 50, failed), run('four', 60)]);
  });

  test('is told under Now: its week, then the runs that ended with why one failed', async () => {
    stub.tasks = () =>
      json(200, [
        {
          id: 'waits',
          agent_id: 'critic',
          status: 'queued',
          issue_id: 'issue-7',
          issue_identifier: 'APP-7',
          issue_title: 'Title 7',
        },
      ]);
    stub.runs = () =>
      json(200, [run('one', 2, { issue_id: 'issue-7' }), run('two', 5), run('three', 50, failed)]);
    await start();
    await open(/^Builder/);
    await settle();
    expect(under(nowEnds, 'Recent work')).toEqual([
      '42 runs in the last 7 days',
      '95% succeeded · 8 min on average',
    ]);
    expect(bars()?.props.accessibilityLabel).toMatch(/0, 42 with 2 failed$/);
    expect(recent()).toEqual([
      ...['APP-7 · Completed', '2 h ago · 6 min', 'Title 7'],
      ...['Completed', '5 h ago · 6 min', 'Do two'],
      ...['Failed', '2 d ago · 6 min', 'Do three', 'The runtime went offline'],
    ]);
    expect(await storedText()).not.toMatch(/raw server text|Do two|Do three/);
  });

  test('says that no run ended in the week of an agent that ran before, over its empty bars', async () => {
    stub.activity = () => json(200, [day({ agent_id: 'critic' })]);
    await start();
    await open(/^Builder/);
    await settle();
    expect(under(nowEnds, 'Recent work')).toEqual(['No runs in the last 7 days']);
    expect(bars()?.props.accessibilityLabel).toMatch(/: 0, 0, 0, 0, 0, 0, 0$/);
  });

  test('of an agent that never ran is told in one sentence, in place of its empty parts', async () => {
    stub.activity = () => json(200, []);
    stub.runs = () => json(200, []);
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText('Nothing running or waiting, and no runs yet.')).toBeOnTheScreen();
    expect(detail().queryByRole('heading', { name: /^(Now|Recent work)$/ })).toBeNull();
    expect(detail().queryByText(/runs in the last 7 days|No finished work/)).toBeNull();
    expect(bars()).toBeNull();

    // Work that starts brings the parts back.
    stub.tasks = () =>
      json(200, [{ id: 'first', agent_id: 'builder', status: 'running', issue_title: 'First' }]);
    await act(() => stub.sockets.at(-1)?.receive({ type: 'task:dispatch' }));
    await settle();
    expect(detail().getByRole('heading', { name: 'Now' })).toBeOnTheScreen();
    expect(detail().queryByText(/no runs yet/)).toBeNull();
  });

  test('does not say that an agent never ran while a task cannot be read, which may be its own', async () => {
    stub.activity = () => json(200, []);
    stub.runs = () => json(200, []);
    stub.tasks = () => json(200, [{ id: 7 }]);
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().queryByText(/no runs yet/)).not.toBeOnTheScreen();
    expect(detail().getByText(/^Some work in this workspace could not be shown/)).toBeOnTheScreen();
  });

  test('shows more runs once asked, and those of each agent on its own page alone', async () => {
    const late = Promise.withResolvers<void>();
    stub.runs = ({ url }) =>
      url.includes('/critic/')
        ? json(200, [run('of-critic', 1)])
        : Effect.as(
            Effect.promise(() => late.promise),
            json(200, [run('of-builder', 1)]),
          );
    await start();
    await open(/^Builder/);
    await pass(100);
    await act(() => navigation.goBack());
    await open(/^Critic/);
    await act(async () => late.resolve());
    await settle();
    expect(detail().getByText('Do of-critic')).toBeOnTheScreen();
    expect(screen.queryByText('Do of-builder')).not.toBeOnTheScreen();

    stub.runs = () =>
      json(
        200,
        [1, 2, 3, 4, 5].map((ago) => run(`${ago}`, ago)),
      );
    await act(() => navigation.goBack());
    await open(/^Builder/);
    await settle();
    expect(detail().getAllByText(/^Do /)).toHaveLength(3);
    await press('Show more');
    await settle();
    expect(detail().getAllByText(/^Do /)).toHaveLength(5);
    expect(detail().queryByRole('button', { name: 'Show more' })).not.toBeOnTheScreen();
  });

  test('loads, fails and is tried again part by part, each with the rest in place', async () => {
    let answer: Answer = () => Effect.never;
    stub.activity = (request) => answer(request);
    stub.runs = (request) => answer(request);
    await start();
    await open(/^Builder/);
    expect(detail().getByLabelText('Loading the runs in the last 7 days…')).toBeOnTheScreen();
    expect(detail().getByLabelText('Loading recent work…')).toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Instructions' })).toBeOnTheScreen();

    answer = () => json(500, {});
    await restart();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText('Couldn’t load the runs in the last 7 days.')).toBeOnTheScreen();
    expect(detail().getByText('Couldn’t load recent work.')).toBeOnTheScreen();
    expect(detail().getByRole('heading', { name: 'Now' })).toBeOnTheScreen();

    stub.activity = () => json(200, [day()]);
    const tries = detail().getAllByRole('button', { name: 'Try again' });
    expect(tries).toHaveLength(2);
    if (tries[0] !== undefined) await userEvent.press(tries[0]);
    await pass(3_000);
    expect(bars()).toBeOnTheScreen();
    expect(detail().getByText('Couldn’t load recent work.')).toBeOnTheScreen();

    stub.runs = () => json(200, [run('one', 2)]);
    await userEvent.press(detail().getByRole('button', { name: 'Try again' }));
    await settle();
    expect(recent()).toEqual(['Completed', '2 h ago · 6 min', 'Do one']);
  });

  test('still says the week loads while recent work has failed', async () => {
    stub.activity = () => Effect.never;
    stub.runs = () => json(500, {});
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText('Couldn’t load recent work.')).toBeOnTheScreen();
    expect(detail().getByLabelText('Loading the runs in the last 7 days…')).toBeOnTheScreen();
    expect(
      detail().queryByText(/^The runs in the last 7 days are not saved/),
    ).not.toBeOnTheScreen();
  });

  test('gives no sum when an entry of the week cannot be read, and says when nothing has finished', async () => {
    stub.activity = () => json(200, [day(), day({ bucket_at: 'yesterday' })]);
    stub.runs = () => json(200, []);
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText(/^The runs in the last 7 days could not be shown/)).toBeOnTheScreen();
    expect(detail().queryByText(/succeeded/)).not.toBeOnTheScreen();
    expect(recent()).toEqual(['No finished work yet.']);
  });

  test('that loaded says nothing under it when only the week has failed', async () => {
    stub.activity = () => json(500, {});
    stub.runs = () => json(200, [run('one', 2)]);
    await start();
    await open(/^Builder/);
    await settle();
    expect(detail().getByText('Couldn’t load the runs in the last 7 days.')).toBeOnTheScreen();
    expect(recent()).toEqual(['Completed', '2 h ago · 6 min', 'Do one']);
  });

  test('is absent, with no error, for a reader the server refuses', async () => {
    stub.activity = () => json(403, {});
    stub.runs = () => json(403, {});
    await start();
    await open(/^Builder/);
    await settle();
    expect(under(nowEnds, 'About')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
  });

  test.each([
    ['week', { activity: () => json(200, 'broken') }, 'task:completed'],
    ['computers', { runtimes: 'broken' }, 'daemon:register'],
  ])(
    'is dated once when only the %s could not be loaded again',
    async (_part, unreadable, event) => {
      stub.agents = [{ ...builder, runtime_id: 'r1' }, critic];
      stub.runtimes = [
        { id: 'r1', name: 'claude (studio)', runtime_mode: 'local', status: 'online' },
      ];
      await start();
      await open(/^Builder/);
      await settle();
      expect(detail().queryByText(/^Saved /)).not.toBeOnTheScreen();

      Object.assign(stub, unreadable);
      await act(() => stub.sockets.at(-1)?.receive({ type: event }));
      await settle();
      // Another list loads, so the bar tells of no problem and the page's date alone says that a part is old.
      await act(() => stub.sockets.at(-1)?.receive({ type: 'agent:status' }));
      await settle();

      expect(screen.queryByText('Server problem')).not.toBeOnTheScreen();
      expect(detail().getByText('42 runs in the last 7 days')).toBeOnTheScreen();
      expect(detail().getByLabelText(/^Runtime, .*Online$/)).toBeOnTheScreen();
      expect(detail().getAllByText(/^Saved /)).toHaveLength(1);
    },
  );

  test('offline after a restart, shows the saved week with its time, and says recent work is not saved', async () => {
    await start();
    await open(/^Builder/);
    await settle();
    stub.offline = true;
    await restart();
    await open(/^Builder/);
    await settle();
    expect(bars()).toBeOnTheScreen();
    const week = under('Now', 'Recent work');
    expect(week).toContain('95% succeeded · 8 min on average');
    expect(detail().getAllByText(/^saved /i)).toHaveLength(1);
    expect(recent()).toEqual([
      'Not saved on this phone. Recent work loads when you are back online.',
    ]);
    expect(detail().queryByText('Do one')).not.toBeOnTheScreen();
  });

  test('that was loaded stays readable when the connection drops, and says it is not saved', async () => {
    stub.runs = () => {
      const page = json(200, [run('one', 2), run('two', 3), run('three', 4), run('four', 5)]);
      page.headers.set('X-Agent-Tasks-Next-Cursor', 'older');
      return page;
    };
    await start();
    await open(/^Builder/);
    await settle();
    stub.offline = true;
    await act(() => stub.sockets.at(-1)?.drop());
    await press('Show more');
    for (let waited = 0; waited < 3; waited += 1) await settle();
    expect(detail().getByText('Do one')).toBeOnTheScreen();
    expect(recent().at(-1)).toBe(
      'Recent work is not saved on this phone. It updates when you are back online.',
    );
  });
});

describe('whose an agent is', () => {
  const owned = (owner_id: string) => ({ ...builder, owner_id, max_concurrent_tasks: 3 });

  test.each([
    ['another member', 'dana', ['Owner, Dana Reyes']],
    ['a person whose name is not known', 'someone', []],
    ['the person signed in', testAccount.id, ['Owner, You']],
  ])('is told for %s, and never by an ID', async (_, owner, labels) => {
    stub.agents = [owned(owner)];
    stub.members = [
      { user_id: 'dana', name: 'Dana Reyes', email: 'dana@example.test', role: 'admin' },
    ];
    await start();
    await open(/^Builder/);
    await settle();
    expect(
      detail()
        .queryAllByLabelText(/^Owner/)
        .map((row) => row.props.accessibilityLabel),
    ).toEqual(labels);
    expect(detail().getByLabelText('At once, Up to 3 tasks')).toBeOnTheScreen();
    expect(screen.queryByText(owner)).not.toBeOnTheScreen();
    expect(await storedText()).not.toMatch(/dana@|admin/);
  });
});

describe('the tool an agent runs on', () => {
  const runtime = (id: string, name: string) => ({
    id,
    daemon_id: 'd',
    name: `${name} (studio)`,
    runtime_mode: 'local',
    provider: name.toLowerCase(),
    status: 'online',
  });
  const bare = { ...builder, runtime_id: 'codex', model: '', thinking_level: '' };

  test('is named on a row with no model and no effort, with no letter beside it', async () => {
    stub.agents = [bare];
    stub.runtimes = [runtime('codex', 'Codex')];
    await start();
    await settle();
    expect(textsIn(await row(/^Builder/))).toEqual(['Builder', 'Codex']);
  });

  test('is named on the page of an agent with no model and no effort', async () => {
    stub.agents = [bare];
    stub.runtimes = [runtime('codex', 'Codex')];
    await start();
    await open(/^Builder/);
    await settle();
    const texts = textsIn(screen.getByTestId('agent-detail'));
    expect(texts.slice(0, texts.indexOf('About'))).toEqual([
      'Builder',
      'Working',
      'Codex',
      'Writes the code\nand ships it',
    ]);
  });

  test('is its own on a computer with several tools', async () => {
    stub.agents = [{ ...builder, runtime_id: 'codex' }];
    stub.runtimes = [runtime('claude', 'Claude'), runtime('codex', 'Codex')];
    await start();
    await settle();
    expect(within(await row(/^Builder/)).getByText('Codex')).toBeOnTheScreen();
    await open(/^Builder/);
    await settle();
    expect(detail().getByLabelText('Runtime, Codex · studio · Online')).toBeOnTheScreen();
  });

  /** Each tool's mark in a part, by whether it is an image, a drawing or neither. */
  const marksIn = (part: Part) =>
    within(part)
      .getAllByTestId('runtime-mark', { includeHiddenElements: true })
      .map((mark) => ({ logos: imagesIn(mark).length, symbols: drawingsIn(mark) > 0 }));
  const logo = { logos: 1, symbols: false };
  const symbol = { logos: 0, symbols: true };

  test.each([
    ['its logo', 'codex', logo],
    ['the neutral symbol when the app does not know the tool', 'acme-tool', symbol],
    ['the neutral symbol when the server did not say its kind', undefined, symbol],
  ])(
    'has %s on its row and twice on its page, offline after a restart',
    async (_, provider, mark) => {
      stub.agents = [{ ...builder, runtime_id: 'codex' }];
      stub.runtimes = [{ ...runtime('codex', 'Codex'), provider }];
      await start();
      await settle();
      stub.offline = true;
      await restart();
      expect(marksIn(await row(/^Builder/))).toEqual([mark]);
      await open(/^Builder/);
      expect(marksIn(screen.getByTestId('agent-detail'))).toEqual([mark, mark]);
    },
  );

  test('has a logo of one shape in the colour of the text, and one with its own colours as it is', async () => {
    stub.agents = [bare, { ...bare, id: 'other', name: 'Other', runtime_id: 'claude' }];
    stub.runtimes = [runtime('codex', 'Codex'), runtime('claude', 'Claude')];
    await start();
    await settle();
    const tintOn = async (name: RegExp) => {
      const [image] = imagesIn(await row(name)).slice(-1);
      return StyleSheet.flatten(image?.props.style)?.tintColor;
    };
    expect(await tintOn(/^Builder/)).toBe(colorsOf('selectric', 'L').textPrimary);
    expect(await tintOn(/^Other/)).toBeUndefined();
  });
});
