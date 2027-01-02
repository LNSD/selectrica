/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native';
import { createRef } from 'react';
import { type HostInstance, View } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resetAllMocks, setDimensions } from 'vitest-native/helpers';
import { dateDelay } from '../../src/app/request-state/list-view';
import { json } from '../../src/client/test-transport';
import { defaultAppearance } from '../../src/services/appearance';
import { controlledPhone } from './controlled-phone';
import {
  goTo,
  heading,
  openFromMenu,
  openSwitcher,
  placeLine,
  press,
  record,
  routes,
  textsIn,
} from './helpers';
import { navigation, openUrl } from './render-app';
import { signedIn } from './signed-in';

const [workspaces, agents, tasks, runtimes] = [
  '/api/workspaces',
  '/api/agents',
  '/api/agent-task-snapshot',
  '/api/runtimes',
];
const phone = controlledPhone(new Date(2026, 11, 21, 9, 41));
const minutesAgo = (minutes: number) =>
  new Date(new Date(2026, 11, 21, 9, 41).getTime() - minutes * 60_000).toISOString();

const agent = (name: string, over: object = {}) => ({
  id: name,
  workspace_id: 'a',
  name,
  status: 'idle',
  runtime_bound: true,
  runtime_id: 'studio',
  ...over,
});
const computer = (host: string, status = 'online') => ({
  id: host,
  name: `Claude (${host})`,
  daemon_id: host,
  runtime_mode: 'local',
  status,
  provider: 'claude',
  last_seen_at: minutesAgo(29),
  owner_id: 'someone-else',
  metadata: {},
});
const task = (id: number, owner: string, status: string, title: string, minutes: number) => ({
  id: `task-${id}`,
  agent_id: owner,
  status,
  issue_id: `issue-${id}`,
  issue_identifier: `ACM-${id}`,
  issue_title: title,
  created_at: minutesAgo(minutes),
  started_at: status === 'running' ? minutesAgo(minutes) : null,
});
const answer = (path: string, list: ReadonlyArray<unknown>) =>
  phone.answer(path, () => json(200, list));

const onAttic = { runtime_id: 'attic', runtime_availability: 'offline' };
const builder = agent('Builder', onAttic);
const critic = agent('Critic', { status: 'working' });
const scribe = agent('Scribe', { status: 'blocked' });
const waitingTasks = [
  task(1, 'Builder', 'queued', 'Older', 12),
  task(2, 'Builder', 'queued', 'Newer', 3),
];
const review = task(412, 'Critic', 'running', 'Review the sign-in form', 8);

const back = () => act(async () => navigation.goBack());
const spoken = (id: RegExp, within_ = screen) =>
  within_.queryAllByTestId(id).map(({ props }) => props.accessibilityLabel as string);
const rows = () => spoken(/^summary row /);
const groups = () =>
  screen
    .queryAllByTestId(/^summary (?!row)/)
    .map(({ props }) => (props.testID as string).replace('summary ', ''));
/** Every time a saved copy is dated by, wherever it stands. */
const dates = () => screen.queryAllByText(/saved (?!copies)/i);
const teamLine = () => placeLine(/^Team/);
const builderRow = 'Builder, needs attention, Runtime offline, 2 tasks waiting, 12 min';
const criticRow = 'Critic, working, ACM-412, Review the sign-in form, 8 min';

const open = async (at = '/workspace/team') => {
  await phone.start(at);
  await phone.pass('1 second');
};

beforeEach(async () => {
  await signedIn();
  answer(workspaces, [{ id: 'a', name: 'Acme', slug: 'acme' }]);
  answer(agents, [agent('Idler'), critic, builder]);
  answer(tasks, [...waitingTasks, review]);
  answer(runtimes, [computer('studio'), computer('attic', 'offline')]);
});
afterEach(async () => {
  resetAllMocks();
  await phone.reset();
  vi.restoreAllMocks();
});

describe('the way to what needs a person, and back', () => {
  test('is one tap from Team, with no request', async () => {
    await open();
    expect(await teamLine()).toBe('Team, 1 needs attention · 1 computer offline');
    const before = phone.sent().length;
    expect(heading()).toEqual(['Acme', 'Team', '1 needs attention · 1 computer offline']);
    expect(phone.sent()).toHaveLength(before);
    await press(builderRow);
    expect(routes()).toEqual(['Places:Team', 'Agent']);
    expect(
      screen.getByRole('heading', { name: 'Builder, Waiting for its computer' }),
    ).toBeOnTheScreen();
    await back();
    expect(screen.getByRole('heading', { name: 'Team' })).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Team']);
  });

  test('is the same offline, from what is saved after a restart', async () => {
    await open();
    await phone.disconnect();
    await phone.restart();
    await goTo(/^Team/);
    await phone.pass(dateDelay);
    // Said once for the whole view: the summary and the rows keep what they hold.
    expect(await teamLine()).toBe('Team, 1 needs attention · 1 computer offline');
    expect(heading()[1]).toMatch(/^· saved \d\d:41/);
    expect(dates()).toHaveLength(1);
    expect(rows()).toEqual([
      'Builder, needs attention, Runtime offline, 2 tasks waiting',
      'Critic, working, ACM-412, Review the sign-in form',
      expect.stringMatching(/^attic, offline, Last seen \d\d:12.*, 1 agent cannot start$/),
    ]);
    await press(/^Builder, /);
    expect(
      screen.getByRole('heading', { name: 'Builder, Waiting for its computer' }),
    ).toBeOnTheScreen();
    await back();
    expect(routes()).toEqual(['Places:Team']);
  });

  test('keeps its summary, rows and marks through a drop, with the time on the workspace’s line', async () => {
    //* Given
    await open();
    const marks = () =>
      screen
        .getByTestId('team-summary')
        .queryAll(({ props }) => props.className?.includes('lucide-'))
        .map(({ props }) => [props.className, props.stroke]);
    /** What is drawn under the heading, without how long each task has run or waited, which a saved copy cannot count. */
    const drawn = () =>
      textsIn(screen.getByTestId('team-summary')).filter((said) => !/^(\d+ min|now)$/.test(said));
    const [online, marked] = [drawn(), marks()];
    const [, ...titleAndState] = heading();
    expect(marked).not.toEqual([]);

    //* When
    await phone.disconnect();
    await phone.pass('30 seconds');

    //* Then
    expect(heading()).toEqual([
      'Acme',
      expect.stringMatching(/^· saved \d\d:41/),
      ...titleAndState,
    ]);
    expect(dates()).toHaveLength(1);
    expect(drawn()).toEqual(online);
    expect(marks()).toEqual(marked);

    //* When
    phone.reconnect();
    await phone.pass('60 seconds');

    //* Then
    expect(heading()).toEqual(['Acme', ...titleAndState]);
    expect(drawn()).toEqual(online);
    expect(marks()).toEqual(marked);
  });

  test('opens the computer that is offline, and comes back to Team', async () => {
    await open();
    await press(/^attic, /);
    expect(routes()).toEqual(['Places:Team', 'Runtime']);
    await back();
    expect(routes()).toEqual(['Places:Team']);
  });
});

describe('a link', () => {
  const attic = `/workspace/runtimes/${encodeURIComponent('["local","attic"]')}`;
  test.each([
    ['/workspace/team', ['Places:Team']],
    ['/workspace', ['Places:Agents']],
    ['/workspace/agent/Builder', ['Places:Team', 'Agent']],
    ['/workspace/runtimes', ['Places:Runtimes']],
    ['/workspace/skills', ['Places:Skills']],
    [attic, ['Places:Team', 'Runtime']],
  ])('to %s has Team on its way back, once, then the opening place', async (path, stack) => {
    await open(path);
    expect(routes()).toEqual(stack);
    if (path !== '/workspace/team') {
      await back();
      expect(routes()).toEqual(['Places:Team']);
    }
    await back();
    expect(routes()).toEqual(['Places:Chats']);
    expect(navigation.canGoBack()).toBe(false);

    // Over Team already open, the way back is the same.
    await act(async () => openUrl('/workspace/team'));
    await act(async () => openUrl(path));
    expect(routes()).toEqual(stack);
    await act(async () => openUrl('/workspace/team'));
    expect(routes()).toEqual(['Places:Team']);
    await act(async () => openUrl(path));
    expect(routes()).toEqual(stack);
  });

  test('to an agent over another screen leads back to that screen', async () => {
    await open('/');
    await openFromMenu(/^Settings/);
    await act(async () => openUrl('/workspace/agent/Builder'));
    expect(routes()).toEqual(['Places:Chats', 'Settings', 'Agent']);
  });
});

describe('the summary', () => {
  test('names who needs a person, who works and which computer is offline, and ends there', async () => {
    await open();
    expect(groups()).toEqual(['Needs attention', 'Working', 'Computers offline']);
    const buttons = screen
      .getAllByRole('button')
      .map(({ props }) => props.accessibilityLabel as string);
    expect(buttons).toEqual([
      builderRow,
      criticRow,
      expect.stringMatching(/^attic, offline, Last seen \d\d:12.*, 1 agent cannot start$/),
      'New chat',
    ]);
    // What a row draws, not only its label.
    const row = within(screen.getByTestId('summary row Builder'));
    for (const words of ['Builder', 'Runtime offline · 2 tasks waiting', '12 min'])
      expect(row.getByText(words)).toBeOnTheScreen();
    // The heading over the row says how it stands.
    expect(row.queryByText(/^(Offline|Idle|Waiting)/)).not.toBeOnTheScreen();
    expect(screen.queryByText('Nothing needs attention')).not.toBeOnTheScreen();
  });

  test('lists three, two and one, and leads to the rest of each group', async () => {
    const many = (count: number, name: string, over: object) =>
      Array.from({ length: count }, (_, at) => agent(`${name} ${at + 1}`, over));
    const working = many(5, 'Worker', { status: 'working' });
    answer(agents, [...many(7, 'Stuck', { status: 'blocked' }), ...working]);
    answer(
      tasks,
      working.map(({ id }, at) => task(at, id, 'running', 'Work', 5)),
    );
    answer(runtimes, [
      computer('attic', 'offline'),
      computer('cellar', 'offline'),
      computer('studio', 'offline'),
    ]);
    await open();
    expect(rows().map((name) => name.split(',')[0])).toEqual([
      'Stuck 1',
      'Stuck 2',
      'Stuck 3',
      'Worker 1',
      'Worker 2',
      'attic',
    ]);
    for (const [name, route, params] of [
      ['All 7, Needs attention', 'Agents', { group: 'attention' }],
      ['All 5, Working', 'Agents', { group: 'working' }],
      ['All 3, Computers offline', 'Runtimes', { at: 'offline' }],
    ] as const) {
      await press(name);
      expect(navigation.getCurrentRoute()).toMatchObject({ name: route, params });
      await back();
      expect(routes()).toEqual(['Places:Team']);
    }
  });

  test('keeps the time of a row going while nothing else changes', async () => {
    await open();
    expect(rows()[1]).toBe(criticRow);
    await phone.pass('5 minutes');
    expect(rows()[1]).toMatch(/^Critic, .*, 13 min$/);
  });

  test('says that nothing needs attention, with what is going on', async () => {
    answer(agents, [agent('Idler'), critic]);
    answer(tasks, [review]);
    answer(runtimes, [computer('studio')]);
    await open();
    expect(screen.getByText('Nothing needs attention')).toBeOnTheScreen();
    expect(groups()).toEqual(['Working']);

    answer(tasks, []);
    answer(agents, [agent('Idler'), agent('Critic')]);
    await phone.event('task:completed');
    await phone.event('agent:status');
    await phone.pass('10 seconds');
    expect(groups()).toEqual([]);
    expect(screen.getByText('No agent is working · 1 computer online')).toBeOnTheScreen();
  });

  test('follows a run that starts, as the state of Team does, with nothing tapped', async () => {
    answer(agents, [agent('Idler'), agent('Critic')]);
    answer(tasks, []);
    answer(runtimes, [computer('studio')]);
    await open();
    expect(await teamLine()).toBe('Team, 2 agents · 1 computer online');
    answer(agents, [agent('Idler'), critic]);
    answer(tasks, [review]);
    await phone.event('agent:status');
    await phone.event('task:dispatch');
    await phone.pass('10 seconds');
    expect(await teamLine()).toBe('Team, 1 working · 2 agents');
    expect(rows()).toEqual([criticRow]);
  });
});

describe('the lists behind the summary', () => {
  test('say that they load, then what they hold, and never count one that did not', async () => {
    const list = phone.hold(agents);
    await phone.start('/workspace/team');
    await act(() => list.asked);
    await phone.pass('1 second');
    expect(await teamLine()).toBe('Team, 1 computer offline · 1 computer online');
    await phone.pass('1 second');
    expect(
      within(screen.getByTestId('team-summary')).getByText('Loading agents…'),
    ).toBeOnTheScreen();
    expect(groups()).toEqual(['Computers offline']);
    expect(screen.queryByText(/needs attention/)).not.toBeOnTheScreen();
    await list.release(() => json(200, [critic]));
    await phone.pass('1 second');
    expect(screen.queryByText('Loading agents…')).not.toBeOnTheScreen();
    expect(rows()[0]).toBe(criticRow);
  });

  test.each([
    ['could not be loaded', 503, 0],
    ['are refused to this person', 403, 1],
  ])('claim that nothing needs a person when the tasks %s: %i', async (_name, status, claims) => {
    // On a runtime this person cannot see, only a waiting task tells that the agent needs them.
    answer(agents, [builder]);
    answer(runtimes, [computer('studio')]);
    phone.answer(tasks, () => json(status, {}));
    await open();
    expect(screen.queryAllByText('Nothing needs attention')).toHaveLength(claims);
  });

  test('leave Team its name alone while neither has loaded', async () => {
    const lists = [phone.hold(agents), phone.hold(runtimes)];
    await phone.start('/workspace/team');
    await act(() => Promise.all(lists.map(({ asked }) => asked)));
    expect(await teamLine()).toBe('Team');
    for (const list of lists) await list.release(() => json(200, []));
  });

  test.each([
    ['agents', agents, 'agent:status'],
    ['runtimes', runtimes, 'daemon:register'],
  ])('date Team when only the %s stopped being current', async (_name, path, event) => {
    await open('/');
    await phone.pass('5 minutes');
    phone.answer(path, () => json(403, {}));
    await phone.event(event);
    await phone.pass('10 seconds');
    expect(await teamLine()).toBe('Team, 1 needs attention · 1 computer offline');
    expect(heading()[1]).toMatch(/^· saved \d\d:41/);
    expect(dates()).toHaveLength(1);
  });

  test('move the rows once, when all are in, as the team catches up', async () => {
    await open();
    await phone.disconnect();
    await phone.pass('30 seconds');
    const saved = rows();
    expect(saved).toHaveLength(3);
    const top = heading();

    // The agent list comes back first: alone it would put Scribe over Builder, under the finger.
    answer(agents, [scribe, critic, agent('Builder', { runtime_id: 'attic' })]);
    answer(tasks, [review]);
    const computers = phone.hold(runtimes);
    phone.reconnect();
    // Until the reload is out: held much longer, it would time out and let the rows go.
    for (let second = 0; second < 60 && phone.waiting() === 0; second += 1)
      await phone.pass('1 second');
    expect(phone.waiting()).toBe(1);
    await phone.pass('1 second');
    expect(rows()).toEqual(saved);
    // The date and the summary are of the same copies as the rows.
    expect(heading()).toEqual(top);
    expect(dates()).toHaveLength(1);

    await computers.release(() => json(200, [computer('studio'), computer('attic')]));
    await phone.pass('2 seconds');
    expect(rows()).toEqual([
      'Scribe, needs attention, Blocked',
      expect.stringMatching(/^Critic, working, ACM-412, Review the sign-in form, \d+ min$/),
    ]);
    expect(dates()).toEqual([]);

    // Caught up: a live change of one list shows at once, though another is still being loaded.
    const later = phone.hold(runtimes);
    answer(agents, [critic]);
    await phone.event('daemon:register');
    await phone.event('agent:status');
    for (let second = 0; second < 60 && phone.waiting() === 0; second += 1)
      await phone.pass('1 second');
    await phone.pass('2 seconds');
    expect(phone.waiting()).toBe(1);
    expect(rows()).toEqual([expect.stringMatching(/^Critic, working,/)]);
    await later.release(() => json(200, [computer('studio')]));
  });

  test.each([
    ['on a start from saved copies', 'start'],
    ['after a drop too short to be told', 'drop'],
  ])('move the rows once, with no date, %s', async (_name, gap) => {
    await open();
    const before = rows();
    expect(before).toHaveLength(3);
    if (gap === 'start') await phone.stop();
    else await phone.disconnect();
    const held = [phone.hold(agents), phone.hold(tasks), phone.hold(runtimes)] as const;
    phone.reconnect();
    if (gap === 'start') await phone.start('/workspace/team');
    for (let tenth = 0; tenth < 40 && phone.waiting() < 3; tenth += 1)
      await phone.pass('100 millis');
    expect(phone.waiting()).toBe(3);

    const names = () => rows().map((row) => row.split(',')[0]);
    const replies = [
      [scribe, critic, agent('Builder', { runtime_id: 'attic' })],
      [review],
      [computer('studio'), computer('attic')],
    ];
    for (const [index, list] of held.entries()) {
      expect(names()).toEqual(['Builder', 'Critic', 'attic']);
      expect(heading()).toEqual(['Acme', 'Team', '1 needs attention · 1 computer offline']);
      await list.release(() => json(200, replies[index]));
      await phone.pass('500 millis');
      expect(dates()).toEqual([]);
    }
    expect(names()).toEqual(['Scribe', 'Critic']);
  });

  test('show who needs a person after a drop, though one list keeps failing to load', async () => {
    await open();
    const names = () => rows().map((row) => row.split(',')[0]);
    expect(names()).toEqual(['Builder', 'Critic', 'attic']);
    await phone.disconnect();
    await phone.pass('30 seconds');
    answer(agents, [scribe, critic, agent('Builder', { runtime_id: 'attic' })]);
    answer(tasks, [review]);
    phone.answer(runtimes, () => json(503, {}));
    phone.reconnect();
    await phone.pass('60 seconds');
    expect(names()).toEqual(['Scribe', 'Critic', 'attic']);
  });

  test('show a live change with no date after one list failed and recovered', async () => {
    await open();
    phone.answer(runtimes, () => json(503, {}));
    await phone.event('daemon:register');
    await phone.pass('3 seconds');
    expect(dates()).toHaveLength(1);
    answer(runtimes, [computer('studio'), computer('attic', 'offline')]);
    await phone.pass('90 seconds');
    expect(dates()).toEqual([]);

    const later = phone.hold(agents);
    await phone.event('agent:status');
    await phone.pass('2 seconds');
    expect(phone.waiting()).toBe(1);
    expect(dates()).toEqual([]);
    await later.release(() => json(200, [critic]));
  });

  test('never show another workspace’s people after a switch', async () => {
    answer(workspaces, [
      { id: 'a', name: 'Acme', slug: 'acme' },
      { id: 'b', name: 'Beta', slug: 'beta' },
    ]);
    await open();
    expect(rows()).toHaveLength(3);
    const lists = [phone.hold(agents), phone.hold(tasks), phone.hold(runtimes)];
    await openSwitcher();
    await act(async () => screen.getByRole('button', { name: /^Beta/ }).props.onClick());
    await phone.pass('2 seconds');
    expect(routes()).toEqual(['Places:Team']);
    expect(rows()).toEqual([]);
    for (const list of lists) await list.release(() => json(200, []));
  });
});

describe('the rows of Team', () => {
  const phoneOf = (width: number, fontScale = 1) =>
    act(async () => setDimensions({ width, height: 800, scale: 2, fontScale }));
  const limits = () =>
    within(screen.getByTestId('summary row Builder'))
      .getAllByText(/./)
      .map(({ props }) => props.numberOfLines)
      .filter((lines) => lines !== undefined);

  test('cut no words of a row once the text is larger', async () => {
    await phoneOf(360);
    await open();
    expect(limits()).toEqual([1, 1]);
    await phoneOf(360, 2);
    expect(limits()).toEqual([]);
  });

  test('cut no words of a row once the app’s own text is larger, with the phone’s at its default', async () => {
    await AsyncStorage.setItem(
      'settings/appearance',
      record({ ...defaultAppearance, textSize: 130 }),
    );
    await phoneOf(360);
    await open();
    expect(limits()).toEqual([]);
  });
});

describe('a list opened at a group', () => {
  type Measured = (x: number, y: number, width: number, height: number) => void;
  type Measures = { measureLayout: (page: unknown, answer: Measured) => void };
  /** Where each group stands in the list. The renderer lays nothing out. */
  const tops: Readonly<Record<string, number>> = { 'group attention': 100, 'group working': 500 };
  /** Gives every view its place from `tops`, and returns where the page was scrolled to so far. */
  const scrolledTo = async () => {
    const ref = createRef<HostInstance>();
    await render(<View ref={ref} />);
    let methods: object | null = ref.current;
    while (methods !== null && !Object.hasOwn(methods, 'measureLayout'))
      methods = Object.getPrototypeOf(methods);
    await cleanup();
    if (methods === null) throw new Error('A view has no measureLayout.');
    vi.spyOn(methods as Measures, 'measureLayout').mockImplementation(function (
      this: unknown,
      _page,
      answer,
    ) {
      const { testID = '' } = (this as { props: { testID?: string } }).props;
      answer(0, tops[testID] ?? -1, 300, 20);
    });
    const { default: commands } = await vi.importActual<{
      default: { scrollTo: (list: unknown, x: number, y: number, animated: boolean) => void };
    }>('react-native/Libraries/Components/ScrollView/ScrollViewCommands');
    const scrollTo = vi.spyOn(commands, 'scrollTo').mockImplementation(() => {});
    return () => scrollTo.mock.calls.map(([, , y]) => y);
  };
  const layOut = (group: string) =>
    fireEvent(screen.getByTestId(group), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 400 } },
    });

  test('goes to the group asked for each time, also in a list still open', async () => {
    //* Given
    const many = (count: number, name: string, status: string) =>
      Array.from({ length: count }, (_, at) => agent(`${name} ${at + 1}`, { status }));
    const working = many(5, 'Worker', 'working');
    answer(agents, [...many(7, 'Stuck', 'blocked'), ...working]);
    answer(
      tasks,
      working.map(({ id }, at) => task(at, id, 'running', 'Work', 5)),
    );
    const scrolls = await scrolledTo();
    await open();

    //* When
    await press('All 5, Working');
    await layOut('group attention');
    await layOut('group working');
    // Its height changes as rows come and go.
    await layOut('group working');

    //* Then
    expect(scrolls()).toEqual([500]);

    //* When
    await back();
    await press('All 5, Working');
    await back();
    await press('All 7, Needs attention');

    //* Then
    expect(scrolls()).toEqual([500, 500, 100]);

    //* When
    await back();
    await openFromMenu(/^Agents/);

    //* Then
    expect(routes()).toEqual(['Places:Agents']);
    expect(scrolls()).toEqual([500, 500, 100]);
  });
});

test('Back from either list returns to Team', async () => {
  await open();
  await openFromMenu(/^Agents/);
  await back();
  await openFromMenu(/^Runtimes/);
  expect(routes()).toEqual(['Places:Runtimes']);
  await back();
  expect(routes()).toEqual(['Places:Team']);
});
