import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { afterEach, describe, expect, test } from 'vitest';
import { dateDelay } from '../../src/app/agents/view';
import { cloudUrl } from '../../src/client/server';
import { json, testServerUrl } from '../../src/client/test-transport';
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import agentsReply from '../exchanges/fixtures/v0.17.0/OUT-035.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { navigation } from './render-app';
import { secureStore } from './secure-store.setup';
import { signedIn, testAccount } from './signed-in';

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
/** Switches to the workspace `name` in the open picker, and lets the switch settle. */
const choose = async (name: string) => {
  await userEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${name}`) }));
  await press(`Switch to ${name}`);
  await phone.pass('1 second');
};
const switchWorkspace = async (from: string, to: string) => {
  await press(`Workspace: ${from}. Switch workspace`);
  await choose(to);
};

/** Refreshes by the control that shows once live updates, which never connect here, have been away for a while. */
const refreshAgents = async () => {
  await phone.pass(dateDelay);
  await press('Refresh agents');
};

/** A signed-in phone showing the recorded agent, in the recorded workspace the person chose over `other`. */
const showingAgents = async (other?: typeof home) => {
  await signedIn();
  phone.answer(workspaces, () =>
    json(workspacesReply.response.status, other === undefined ? [home] : [other, home]),
  );
  phone.answer(agents, () => agentReply());
  await phone.start();
  if (other !== undefined) await switchWorkspace(other.name, home.name);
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
    await switchWorkspace(home.name, other.name);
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

describe('two workspaces through an outage', () => {
  /** Both workspaces loaded, the other one last and shown, and then the connection lost. */
  const losingConnection = async () => {
    await showingAgents(other);
    phone.answer(agents, () => agentReply({ id: 'other-agent', name: 'Other agent' }));
    await switchWorkspace(home.name, other.name);
    await row('Other agent');
    phone.disconnect();
  };

  test('stay readable with their date, and the switcher names the failure', async () => {
    //* Given
    await losingConnection();

    //* When
    await refreshAgents();
    await phone.pass('5 seconds');

    //* Then
    expect((await row('Other agent')).getByText('Idle')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
    await press(`Workspace: ${other.name}. Switch workspace`);
    expect(
      await screen.findByText(/^You’re offline, or the server can’t be reached/),
    ).toBeOnTheScreen();
    await choose(home.name);
    await phone.pass('5 seconds');
    expect((await row(agent.name)).getByText('Idle')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
  });

  test('refresh only the one shown once connected, not the one loaded last', async () => {
    //* Given
    await losingConnection();
    await switchWorkspace(other.name, home.name);
    await phone.pass('5 seconds');
    const asked: Array<string | undefined> = [];
    phone.answer(agents, (request) => {
      asked.push(request.headers['x-workspace-id']);
      return agentReply({ status: 'working' });
    });
    phone.reconnect();

    //* When
    await press('Refresh agents');

    //* Then
    expect((await row(agent.name)).getByText('Working')).toBeOnTheScreen();
    expect(asked).toEqual([home.id]);
  });
});

describe('a workspace list the old server sends late', () => {
  const cloud = 'Multica Cloud, multica.ai';
  const oldToken = 'mul_test';
  const newToken = 'mul_new0123456';

  /** A phone whose check for a workspace on its server is unanswered when the person chooses Cloud instead. */
  const choosingCloud = async () => {
    await signedIn({ secret: oldToken });
    phone.answer(workspaces, () => json(200, []));
    phone.answer(agents, () => agentReply());
    await phone.start();
    const late = phone.hold(workspaces);
    await press('Check again');
    await act(() => late.asked);
    await press('Change server');
    await press(cloud);
    await screen.findByText('Sign in to Multica Cloud');
    return late;
  };

  const routes = () => navigation.getRootState()?.routes.map((route) => route.name);
  const activeServer = async () =>
    JSON.parse((await AsyncStorage.getItem('environments')) ?? 'null').value.active.url;

  test('changes nothing once another server replaced it', async () => {
    //* Given
    const late = await choosingCloud();
    phone.answer(workspaces, () => json(200, [other]));
    phone.answer('/api/me', () => json(200, testAccount));
    phone.answer(agents, () => agentReply({ id: 'other-agent', name: 'Other agent' }));
    await userEvent.press(await screen.findByRole('radio', { name: 'Access token' }));
    await userEvent.type(await screen.findByLabelText('Personal access token'), newToken);
    await press('Sign in');
    await row('Other agent');

    //* When
    // The change of server normally ends this request, so nothing is delivered here. The reply arrives only if that
    // stops working, and this case fails only when the app then accepts it too.
    await late.release(() => json(200, [home]));
    await phone.pass('1 second');

    //* Then
    expect(
      screen.getByRole('button', { name: `Workspace: ${other.name}. Switch workspace` }),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('agent Other agent')).toBeOnTheScreen();
    expect(screen.queryByText(/no longer available/)).not.toBeOnTheScreen();
    expect(routes()).toEqual(['Workspace']);
    expect(await activeServer()).toBe(cloudUrl);
    expect([...secureStore.values()]).toContain(newToken);
    expect([...secureStore.values()]).not.toContain(oldToken);
  });

  test('is shown on that server once the person gave the other one up', async () => {
    //* Given
    const late = await choosingCloud();
    await act(async () => navigation.goBack());
    await act(async () => navigation.goBack());
    expect(phone.waiting()).toBe(1);

    //* When
    await late.release(() => json(200, [home]));

    //* Then
    expect(
      await screen.findByRole('button', { name: `Workspace: ${home.name}. Switch workspace` }),
    ).toBeOnTheScreen();
    expect(await screen.findByTestId(`agent ${agent.name}`)).toBeOnTheScreen();
    expect(routes()).toEqual(['Workspace']);
    expect(await activeServer()).toBe(testServerUrl);
    expect([...secureStore.values()]).toContain(oldToken);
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
