/** @module-tag integration */
import { act, screen, within } from '@testing-library/react-native';
import { Duration } from 'effect';
import { StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resetAllMocks, setDimensions } from 'vitest-native/helpers';
import { dateDelay } from '../../src/app/request-state/list-view';
import { parameters } from '../../src/client/parameters';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { press, scrollerOf, titleBarShows } from './helpers';
import { phoneInsets } from './phone-insets';
import { navigation } from './render-app';
import { signedIn } from './signed-in';

const workspaces = '/api/workspaces';
const agents = '/api/agents';
const phone = controlledPhone(new Date(2026, 11, 21, 9, 10));

const agent = (name: string, status = 'idle') => ({
  id: name,
  workspace_id: 'a',
  name,
  status,
  runtime_bound: true,
});
const answerAgents = (...list: ReadonlyArray<unknown>) =>
  phone.answer(agents, () => json(200, list));
const five = [
  agent('Release notes', 'working'),
  agent('Triage', 'working'),
  agent('Docs writer'),
  agent('Code review'),
  { ...agent('Nightly QA'), runtime_availability: 'offline' },
];

/** The space the views around `inside` keep above it. */
const spaceAbove = (inside: ReturnType<typeof screen.getByText>) => {
  let total = 0;
  for (let view = inside.parent; view !== null; view = view.parent)
    total += Number(StyleSheet.flatten(view.props.style)?.paddingTop ?? 0);
  return total;
};

const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
const agentsButton = () => screen.findByRole('button', { name: /^Agents/ });
const line = async () => (await agentsButton()).props.accessibilityLabel;
const teamLine = async () =>
  (await screen.findByRole('button', { name: /^Team/ })).props.accessibilityLabel;

beforeEach(async () => {
  await signedIn();
  phone.answer(workspaces, () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  answerAgents(...five);
});
afterEach(() => phone.reset());

describe('a start, signed in', () => {
  test('opens Home alone, with the Team tile over Auto and Settings', async () => {
    await phone.start();
    await phone.pass('1 second');
    expect(titleBarShows('Home')).toBe(false);
    expect(screen.queryByText(/selectrica/i)).not.toBeOnTheScreen();
    const tiles = screen.getAllByRole('button').map(({ props }) => props.accessibilityLabel);
    expect(tiles.slice(-3)).toEqual(['Team, 5 agents', 'Auto, None yet', 'Settings, Connected']);
    expect(screen.queryByRole('button', { name: /^(Agents|Runtimes)/ })).not.toBeOnTheScreen();
    expect(routes()).toEqual(['Home']);
    expect(navigation.canGoBack()).toBe(false);
  });

  test.each([
    ['the server is slow to accept', () => phone.acceptAfter('3 seconds')],
    ['drops at first', () => phone.reconnect({ live: false })],
  ])(
    'catches up with a change made before a connection that %s, with no event',
    async (_, delay) => {
      //* Given
      answerAgents(agent('Triage'));
      delay();
      await phone.start();
      await phone.pass('1 second');
      const loaded = await teamLine();
      answerAgents(agent('Triage'), agent('Scribe', 'blocked'));

      //* When
      phone.reconnect();
      await phone.pass('30 seconds');

      //* Then
      expect(loaded).toBe('Team, 1 agent');
      expect(await teamLine()).toBe('Team, 1 needs attention · 2 agents');
      expect(phone.sent().filter((path) => path === agents)).toHaveLength(2);
    },
  );

  test('offline opens Home from what is saved, dated once the list is not current', async () => {
    await phone.start();
    await phone.pass('1 second');
    await phone.disconnect();
    await phone.restart();
    expect(
      await screen.findByRole('button', { name: 'Workspace: Acme. Switch workspace' }),
    ).toBeOnTheScreen();
    expect(await teamLine()).toMatch(/^Team, /);
    await phone.pass(dateDelay);
    expect(await teamLine()).toMatch(/^Team, Updated \d\d:10/);
    expect(routes()).toEqual(['Home']);
  });
});

describe('Home, with no title bar', () => {
  test('starts under the status bar, with the workspace first', async () => {
    //* Given
    phoneInsets({ top: 52 });

    //* When
    await phone.start();
    await phone.pass('1 second');

    //* Then
    const bar = screen.getByRole('button', { name: 'Workspace: Acme. Switch workspace' });
    expect(screen.getAllByRole('button')[0]).toBe(bar);
    expect(spaceAbove(scrollerOf(bar))).toBe(52);
  });

  test('has none either after Back from a screen that has one', async () => {
    //* Given
    await phone.start();
    await phone.pass('1 second');
    await press(/^Team/);
    const onTeam = titleBarShows('Team');

    //* When
    await act(async () => navigation.goBack());

    //* Then
    expect(onTeam).toBe(true);
    expect(titleBarShows('Home')).toBe(false);
  });
});

describe('the Agents button', () => {
  test('opens the agents, and Back returns to the same Team home', async () => {
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    const home = navigation.getRootState()?.routes.map(({ key }) => key);
    await press(/^Agents/);
    expect(await screen.findByTestId('agent Triage')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Runtimes/ })).not.toBeOnTheScreen();
    expect(routes()).toEqual(['Home', 'Team', 'Agents']);
    await act(async () => navigation.goBack());
    expect(navigation.getRootState()?.routes.map(({ key }) => key)).toEqual(home);
    expect(await line()).toBe('Agents, 5 agents · 2 working');
  });

  test('follows a live change, with one request for both screens', async () => {
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    const before = phone.sent().filter((path) => path === agents).length;
    answerAgents(agent('Triage'), agent('Docs writer'));
    await phone.event('agent:status');
    await phone.pass('1 second');
    expect(await line()).toBe('Agents, 2 agents · 2 idle');
    expect(phone.sent().filter((path) => path === agents)).toHaveLength(before + 1);
  });

  test('is dated at the same moment as the agents opened during a drop', async () => {
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    await phone.disconnect();
    await phone.pass(Duration.sum(parameters.pauseDelay, Duration.millis(4_000)));
    await press(/^Agents/);
    const datedNow = () => screen.queryByText(/^Updated /) !== null;
    expect(datedNow()).toBe(false);
    await phone.pass('1 second');
    expect(datedNow()).toBe(true);
    await act(async () => navigation.goBack());
    expect(await line()).toMatch(/^Agents, Updated /);
  });

  test('says that a first list loads, then that none is loaded, never a number', async () => {
    const list = phone.hold(agents);
    await phone.start('/workspace/team');
    await act(() => list.asked);
    expect(await line()).toBe('Agents, Loading agents…');
    phone.answer(agents, () => json(503, {}));
    await list.release(() => json(503, {}));
    await phone.pass('5 seconds');
    expect(await line()).toBe('Agents, Not loaded yet');
  });

  test.each([
    ['an empty list', [], 'Agents, No agents in this workspace'],
    ['a list none of which can be read', [{ id: 7 }], 'Agents, Agents could not be shown'],
    ['one agent', [agent('Triage', 'blocked')], 'Agents, 1 agent · 1 blocked'],
  ])('says what %s holds', async (_name, list, said) => {
    answerAgents(...list);
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    expect(await line()).toBe(said);
  });

  test('is one control, with its line drawn inside it', async () => {
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    const button = await agentsButton();
    expect(within(button).getByText('5 agents ·')).toBeOnTheScreen();
    expect(within(button).getByText('2 working')).toBeOnTheScreen();
    expect(within(button).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('the tiles of Team home', () => {
  const tiles = async () => {
    await agentsButton();
    return ['Agents', 'Skills', 'Runtimes'].map((name) =>
      screen.getByRole('button', { name: new RegExp(`^${name}`) }),
    );
  };
  const styles = async () => (await tiles()).map(({ props }) => StyleSheet.flatten(props.style));
  /** Whether each tile has a row to itself or shares one, and has its icon beside its words or above them. */
  const icons = async () =>
    (await styles()).map(
      ({ width, padding }) =>
        `${width === '100%' ? 'row' : 'half'}, ${padding === 16 ? 'beside' : 'above'}`,
    );
  /** The room kept for the state of the agents, as lines of text. */
  const lines = async () => {
    const [first] = within(await agentsButton())
      .getAllByText(/./)
      .slice(1);
    const state = first?.parent?.parent;
    return StyleSheet.flatten(state?.props.style).minHeight / 20;
  };
  /** Gives the phone's window this width, also while the app is open. */
  const phoneOf = (width: number, fontScale = 1) =>
    act(async () => setDimensions({ width, height: 800, scale: 2, fontScale }));
  afterEach(() => resetAllMocks());

  test.each([
    ['pair Skills and Runtimes at the default text size', 360, 1, 'row, beside', 'half, above'],
    ['pair Skills and Runtimes with text at 115%', 360, 1.15, 'row, beside', 'half, above'],
    ['take a row each with text at 130%', 360, 1.3, 'row, above', 'row, above'],
    ['take a row each with text at 200%', 360, 2, 'row, above', 'row, above'],
    [
      'pair Skills and Runtimes next to the summary on a phone on its side',
      800,
      1,
      'row, beside',
      'half, above',
    ],
  ])('%s', async (_name, width, fontScale, alone, resource) => {
    await phoneOf(width, fontScale);
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    expect(await icons()).toEqual([alone, resource, resource]);
  });

  test.each(['left', 'right'])('count what the camera takes at the %s', async (side) => {
    // Wide enough for an icon beside its words, but for the camera.
    await phoneOf(320);
    phoneInsets({ [side]: 24 });
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    expect(await icons()).toEqual(['row, above', 'row, above', 'row, above']);
  });

  test('keep room for one line of state, from before the first list to a longer state', async () => {
    await phoneOf(360);
    const list = phone.hold(agents);
    await phone.start('/workspace/team');
    await act(() => list.asked);
    expect(await line()).toBe('Agents, Loading agents…');
    expect(await lines()).toBe(1);
    await list.release(() => json(200, five));
    await phone.pass('1 second');
    expect(await line()).toBe('Agents, 5 agents · 2 working');
    expect(await lines()).toBe(1);
  });

  test.each([
    ['yesterday', '1 day', 'yesterday'],
    ['an older day', '7 days', '(21 Dec|Dec 21)'],
  ] as const)(
    'name only the day of a copy saved %s, and the views they open its time too',
    async (_name, later, day) => {
      //* Given
      phone.answer('/api/runtimes', () => json(200, []));
      await phone.start();
      await phone.pass('1 second');
      await phone.stop();
      await phone.disconnect();
      await phone.pass(later);

      //* When
      await phone.start();
      await phone.pass(dateDelay);

      //* Then
      const team = await screen.findByRole('button', { name: /^Team/ });
      expect(team.props.accessibilityLabel).toMatch(new RegExp(`^Team, Updated ${day}$`));
      await press(/^Team/);
      for (const name of ['Agents', 'Runtimes']) {
        const tile = await screen.findByRole('button', { name: new RegExp(`^${name}`) });
        expect(tile.props.accessibilityLabel).toMatch(new RegExp(`^${name}, Updated ${day}$`));
        expect(within(tile).getByText(new RegExp(`^Updated ${day}$`))).toBeOnTheScreen();
        await press(new RegExp(`^${name}`));
        expect(screen.getByText(/^Updated /)).toHaveTextContent(
          new RegExp(`^Updated ${day}, \\d\\d:10`),
        );
        await act(async () => navigation.goBack());
      }
    },
  );

  test('never limit their words to a number of lines, as with a saved date from yesterday', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 21, 23, 50));
    await phoneOf(360);
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    await phone.disconnect();
    await phone.pass('20 minutes');
    expect(await line()).toBe('Agents, Updated yesterday');
    for (const tile of await tiles())
      for (const words of within(tile).getAllByText(/./))
        expect(words.props.numberOfLines).toBeUndefined();
  });
});
