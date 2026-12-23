import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { afterEach, describe, expect, test } from 'vitest';
import { dateDelay } from '../../src/app/agents/view';
import { json } from '../../src/client/test-transport';
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import agentsReply from '../exchanges/fixtures/v0.17.0/OUT-035.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { secureStore } from './secure-store.setup';
import { signedIn } from './signed-in';

const workspaces = '/api/workspaces';
const agents = '/api/agents';

// Local time, as the screen tells it: 21 December 2026, nine in the morning.
const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));

const [home] = workspacesReply.response.body;
const other = { ...home, id: 'other', name: 'Other workspace', slug: 'other' };
const [agent] = agentsReply.response.body;

/** The recorded reply, with its one agent changed by `fields`. */
const agentReply = (fields: Partial<typeof agent> = {}) =>
  json(agentsReply.response.status, [{ ...agent, ...fields }]);

const row = async (name: string) => within(await screen.findByTestId(`agent ${name}`));
const press = async (name: string) => userEvent.press(await screen.findByRole('button', { name }));
const choose = async (name: string) =>
  userEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${name}`) }));

/** Refreshes by the control that shows once live updates, which never connect here, have been away for a while. */
const refreshAgents = async () => {
  await phone.pass(dateDelay);
  await press('Refresh agents');
};

/** A signed-in phone showing the recorded agent. */
const showingAgents = async (...others: ReadonlyArray<typeof home>) => {
  await signedIn();
  phone.answer(workspaces, () => json(workspacesReply.response.status, [home, ...others]));
  phone.answer(agents, () => agentReply());
  await phone.start();
  if (others.length > 0) await choose(home.name);
  await row(agent.name);
};

afterEach(() => phone.reset());

describe('the agents', () => {
  test('stay readable while a refresh waits for its reply, then show what it brings', async () => {
    //* Given
    await showingAgents();
    const refresh = phone.hold(agents);
    await refreshAgents();
    await act(() => refresh.asked);
    expect((await row(agent.name)).getByText('Idle')).toBeOnTheScreen();

    //* When
    await refresh.release(() => agentReply({ status: 'working' }));

    //* Then
    expect((await row(agent.name)).getByText('Working')).toBeOnTheScreen();
    expect(phone.waiting()).toBe(0);
  });

  test("ignore a reply for the previous workspace that arrives after the next one's", async () => {
    //* Given
    await showingAgents(other);
    const late = phone.hold(agents);
    await refreshAgents();
    await act(() => late.asked);
    phone.answer(agents, () => agentReply({ id: 'other-agent', name: 'Other agent' }));
    await press(`Workspace: ${home.name}. Switch workspace`);
    await choose(other.name);
    await row('Other agent');
    expect(phone.waiting()).toBe(1);

    //* When
    await late.release(() => agentReply({ name: 'Late agent' }));

    //* Then
    expect(phone.waiting()).toBe(0);
    expect(await screen.findByTestId('agent Other agent')).toBeOnTheScreen();
    expect(screen.queryByTestId('agent Late agent')).not.toBeOnTheScreen();
  });

  test('reopen offline the next day with the date they loaded', async () => {
    //* Given
    await showingAgents();
    await phone.stop();
    phone.disconnect();
    await phone.pass('1 day');

    //* When
    await phone.start();
    await phone.pass(dateDelay);

    //* Then
    expect((await row(agent.name)).getByText('Idle')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated yesterday, /)).toBeOnTheScreen();
  });

  test('reopened offline from an older copy are replaced by a refresh once connected', async () => {
    //* Given
    await showingAgents();
    await phone.stop();
    phone.disconnect();
    await phone.pass('1 day');
    await phone.start();
    await phone.pass(dateDelay);
    await screen.findByText(/^Updated yesterday, /);
    phone.reconnect();
    phone.answer(agents, () => agentReply({ status: 'working' }));

    //* When
    await press('Refresh agents');

    //* Then
    expect((await row(agent.name)).getByText('Working')).toBeOnTheScreen();
    expect(screen.queryByText(/^Updated yesterday, /)).not.toBeOnTheScreen();
  });

  test('whose saved copy is gone tell the failure offline, in the workspace still chosen', async () => {
    //* Given
    await showingAgents(other);
    phone.disconnect();

    //* When
    await phone.restart({ keep: (key) => !key.endsWith('/agents') });
    await phone.pass('5 seconds');

    //* Then
    expect(
      await screen.findByRole('button', { name: `Workspace: ${home.name}. Switch workspace` }),
    ).toBeOnTheScreen();
    expect(await screen.findByText('The server cannot be reached.')).toBeOnTheScreen();
    expect(screen.queryByTestId(`agent ${agent.name}`)).not.toBeOnTheScreen();
    expect(screen.queryByText('No agents in this workspace')).not.toBeOnTheScreen();
  });
});

describe('a new phone', () => {
  test('opens on the welcome page and sends nothing, after another left a reply pending', async () => {
    //* Given
    await showingAgents();
    const pending = phone.hold(agents);
    await refreshAgents();
    await act(() => pending.asked);
    expect(phone.waiting()).toBe(1);

    //* When
    await phone.reset();
    await phone.start();
    await pending.release(() => agentReply({ name: 'Late agent' }));

    //* Then
    expect(
      await screen.findByRole('button', { name: 'Multica Cloud, multica.ai' }),
    ).toBeOnTheScreen();
    expect(new Date()).toEqual(new Date(2026, 11, 21, 9, 0));
    expect(phone.waiting()).toBe(0);
    expect(phone.sent()).toEqual([]);
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
    expect(secureStore.size).toBe(0);
  });
});
