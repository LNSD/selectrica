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
import { press } from './helpers';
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

const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
const agentsButton = () => screen.findByRole('button', { name: /^Agents/ });
const line = async () => (await agentsButton()).props.accessibilityLabel;

beforeEach(async () => {
  await signedIn();
  phone.answer(workspaces, () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  answerAgents(...five);
});
afterEach(() => phone.reset());

describe('a start, signed in', () => {
  test('opens Home alone, with the agents’ count and first status', async () => {
    await phone.start();
    await phone.pass('1 second');
    expect(screen.getByRole('heading', { name: 'Home' })).toBeOnTheScreen();
    expect(screen.queryByText(/selectrica/i)).not.toBeOnTheScreen();
    expect(await line()).toBe('Agents, 5 agents · 2 working');
    expect(routes()).toEqual(['Home']);
    expect(navigation.canGoBack()).toBe(false);
  });

  test('offline opens Home from what is saved, dated once the list is not current', async () => {
    await phone.start();
    await phone.pass('1 second');
    await phone.disconnect();
    await phone.restart();
    expect(
      await screen.findByRole('button', { name: 'Workspace: Acme. Switch workspace' }),
    ).toBeOnTheScreen();
    expect(await line()).toMatch(/^Agents, /);
    await phone.pass(dateDelay);
    expect(await line()).toMatch(/^Agents, Updated \d\d:10/);
    expect(routes()).toEqual(['Home']);
  });
});

describe('the Agents button', () => {
  test('opens the agents, and Back returns to the same Home', async () => {
    await phone.start();
    await phone.pass('1 second');
    const home = navigation.getRootState()?.routes[0]?.key;
    await press(/^Agents/);
    expect(await screen.findByTestId('agent Triage')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Settings/ })).not.toBeOnTheScreen();
    expect(routes()).toEqual(['Home', 'Agents']);
    await act(async () => navigation.goBack());
    expect(navigation.getRootState()?.routes.map(({ key }) => key)).toEqual([home]);
    expect(await line()).toBe('Agents, 5 agents · 2 working');
  });

  test('follows a live change, with one request for both screens', async () => {
    await phone.start();
    await phone.pass('1 second');
    const before = phone.sent().filter((path) => path === agents).length;
    answerAgents(agent('Triage'), agent('Docs writer'));
    await phone.event('agent:status');
    await phone.pass('1 second');
    expect(await line()).toBe('Agents, 2 agents · 2 idle');
    expect(phone.sent().filter((path) => path === agents)).toHaveLength(before + 1);
  });

  test('is dated at the same moment as the agents opened during a drop', async () => {
    await phone.start();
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
    await phone.start();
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
    await phone.start();
    await phone.pass('1 second');
    expect(await line()).toBe(said);
  });

  test('is one control, with its line drawn inside it', async () => {
    await phone.start();
    await phone.pass('1 second');
    const button = await agentsButton();
    expect(within(button).getByText('5 agents ·')).toBeOnTheScreen();
    expect(within(button).getByText('2 working')).toBeOnTheScreen();
    expect(within(button).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('the tiles', () => {
  const half = '40%';
  const row = '100%';
  const tiles = async () => {
    await agentsButton();
    return ['Agents', 'Runtimes', 'Settings'].map((name) =>
      screen.getByRole('button', { name: new RegExp(`^${name}`) }),
    );
  };
  const styles = async () => (await tiles()).map(({ props }) => StyleSheet.flatten(props.style));
  /** How much of its row each tile takes, in order. */
  const shares = async () => (await styles()).map(({ width }) => width);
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
    ['two columns at the default text size', 360, 1, [half, half, row]],
    ['two columns with text at 115%', 360, 1.15, [half, half, row]],
    ['one column with text at 130%', 360, 1.3, [row, row, row]],
    ['one column with text at 200%', 360, 2, [row, row, row]],
    ['two columns, never three, on a phone on its side', 800, 1, [half, half, row]],
  ])('stand in %s', async (_name, width, fontScale, expected) => {
    await phoneOf(width, fontScale);
    await phone.start();
    await phone.pass('1 second');
    expect(await shares()).toEqual(expected);
  });

  test.each(['left', 'right'])('count what the camera takes at the %s', async (side) => {
    await phoneOf(320);
    phoneInsets({ [side]: 24 });
    await phone.start();
    await phone.pass('1 second');
    expect(await shares()).toEqual([row, row, row]);
  });

  test('keep room for two lines of state side by side, from before the first list to a longer state', async () => {
    await phoneOf(360);
    const list = phone.hold(agents);
    await phone.start();
    await act(() => list.asked);
    expect(await line()).toBe('Agents, Loading agents…');
    expect(await lines()).toBe(2);
    await list.release(() => json(200, five));
    await phone.pass('1 second');
    expect(await line()).toBe('Agents, 5 agents · 2 working');
    expect(await lines()).toBe(2);
  });

  test.each([
    ['upright', 800, 360, [16, 16, 16], [12, 12, 16]],
    ['to its side', 360, 800, [12, 12, 16], [16, 16, 16]],
  ])(
    'take the form of their new width when the phone is turned %s',
    async (_to, from, to, before, after) => {
      /** The padding of each tile: 12 with its icon above its words, 16 with it beside them. */
      const paddings = async () => (await styles()).map(({ padding }) => padding);
      await phoneOf(from);
      await phone.start();
      await phone.pass('1 second');
      expect(await paddings()).toEqual(before);
      await phoneOf(to);
      expect(await paddings()).toEqual(after);
    },
  );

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
    await phone.start();
    await phone.pass('1 second');
    await phone.disconnect();
    await phone.pass('20 minutes');
    expect(await line()).toBe('Agents, Updated yesterday');
    for (const tile of await tiles())
      for (const words of within(tile).getAllByText(/./))
        expect(words.props.numberOfLines).toBeUndefined();
  });
});
