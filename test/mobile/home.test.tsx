/** @module-tag integration */
import { act, screen, within } from '@testing-library/react-native';
import { Duration } from 'effect';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { parameters } from '../../src/client/parameters';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { press } from './helpers';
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
    expect(within(button).getByText('5 agents · 2 working')).toBeOnTheScreen();
    expect(within(button).queryAllByRole('button')).toHaveLength(0);
  });
});
