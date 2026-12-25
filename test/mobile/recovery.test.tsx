/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { Duration } from 'effect';
import { AppState } from 'react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { parameters } from '../../src/client/parameters';
import { cloudUrl } from '../../src/client/server';
import { json, testServerUrl } from '../../src/client/test-transport';
import { loadPolicy } from '../../src/services/load-policy';
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import agentsReply from '../exchanges/fixtures/v0.17.0/OUT-035.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { press, pullToRefresh } from './helpers';
import { navigation, openUrl } from './render-app';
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

/** The agents load again, as they do when one of them changes on the server. */
const reloadAgents = () => phone.event('agent:status');
/** Loses the connection for long enough that a list shows it is no longer current. */
const loseConnection = async () => {
  await phone.disconnect();
  await phone.pass(Duration.sum(parameters.pauseDelay, dateDelay));
};
/** The connection returns, and live updates resume by themselves. */
const connectionReturns = async () => {
  phone.reconnect();
  await phone.pass(parameters.liveResumeBound);
};
const date = () => screen.queryByText(/^Updated /);
const sentTo = (path: string) => phone.sent().filter((sent) => sent === path).length;

/** A signed-in phone showing the recorded agent, in the recorded workspace the person chose over `other`. */
const showingAgents = async (other?: typeof home) => {
  await signedIn();
  phone.answer(workspaces, () =>
    json(workspacesReply.response.status, other === undefined ? [home] : [other, home]),
  );
  phone.answer(agents, () => agentReply());
  await phone.start('/workspace');
  if (other !== undefined) await switchWorkspace(other.name, home.name);
  await row(agent.name);
  // Live updates run once the server accepted the dial.
  await phone.pass('1 second');
};

afterEach(() => phone.reset());

describe('the agents', () => {
  test('stay readable while a reload waits for its reply, then show what it brings', async () => {
    //* Given
    await showingAgents();
    const refresh = phone.hold(agents);
    await reloadAgents();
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
    await reloadAgents();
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
    await phone.disconnect();
    await phone.pass('1 day');

    //* When
    await phone.start('/workspace');
    await phone.pass(dateDelay);

    //* Then
    expect((await row(agent.name)).getByText('Idle')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated yesterday, /)).toBeOnTheScreen();
  });

  test('reopened offline from an older copy are replaced once connected, with no tap', async () => {
    //* Given
    await showingAgents();
    await phone.stop();
    await phone.disconnect();
    await phone.pass('1 day');
    await phone.start('/workspace');
    await phone.pass(dateDelay);
    await screen.findByText(/^Updated yesterday, /);
    phone.answer(agents, () => agentReply({ status: 'working' }));

    //* When
    await connectionReturns();

    //* Then
    expect((await row(agent.name)).getByText('Working')).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('whose saved copy is gone tell the failure offline, in the workspace still chosen', async () => {
    //* Given
    await showingAgents(other);
    await phone.disconnect();

    //* When
    await phone.restart({ at: '/workspace', keep: (key) => !key.endsWith('/agents') });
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

describe('the lists through a lost connection', () => {
  const renamed = { ...other, name: 'Renamed workspace' };
  const added = { ...home, id: 'added', name: 'Added workspace', slug: 'added' };
  const listing = (...list: ReadonlyArray<typeof home>) =>
    phone.answer(workspaces, () => json(200, list));
  const openSwitcher = async () => {
    await press(`Workspace: ${home.name}. Switch workspace`);
    await screen.findByRole('radio', { name: new RegExp(`^${other.name}`) });
    await phone.pass('1 second');
  };
  const controls = () => screen.queryAllByRole('button', { name: /refresh|try again/i });

  test('the agents are dated while it is down, then catch up in place with no tap', async () => {
    //* Given
    await showingAgents();
    expect(date()).not.toBeOnTheScreen();
    await loseConnection();
    expect(date()).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);
    phone.answer(agents, () => agentReply({ status: 'working' }));

    //* When
    await connectionReturns();

    //* Then
    expect((await row(agent.name)).getByText('Working')).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('the agents whose reload fails after it returns stay dated until the next one the app sends', async () => {
    //* Given
    await showingAgents();
    await loseConnection();
    phone.answer(agents, () => json(500, {}));
    const before = sentTo(agents);
    phone.reconnect();
    for (let waited = 0; waited < 30 && sentTo(agents) === before; waited++)
      await phone.pass('1 second');
    await phone.pass('5 seconds');
    expect(sentTo(agents)).toBeGreaterThan(before);
    expect(date()).toBeOnTheScreen();
    expect((await row(agent.name)).getByText('Idle')).toBeOnTheScreen();
    expect(controls()).toHaveLength(0);
    phone.answer(agents, () => agentReply({ status: 'working' }));

    //* When
    await phone.pass(loadPolicy.retry.first);

    //* Then
    expect((await row(agent.name)).getByText('Working')).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('the open switcher catches up in place with no tap, and keeps the workspace selected', async () => {
    //* Given
    await showingAgents(other);
    await openSwitcher();
    await userEvent.press(screen.getByRole('radio', { name: other.name }));
    expect(date()).not.toBeOnTheScreen();
    await loseConnection();
    expect(date()).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `Switch to ${other.name}` })).toBeEnabled();
    listing(renamed, home, added);

    //* When
    await connectionReturns();

    //* Then
    expect(screen.getAllByRole('radio').map((shown) => shown.props.accessibilityLabel)).toEqual([
      renamed.name,
      `${home.name}, Shown now`,
      added.name,
    ]);
    expect(screen.getByRole('button', { name: `Switch to ${renamed.name}` })).toBeEnabled();
    expect(date()).not.toBeOnTheScreen();
  });

  test('the open switcher returns to the workspace shown now when the selected one is gone', async () => {
    //* Given
    await showingAgents(other);
    await openSwitcher();
    await userEvent.press(screen.getByRole('radio', { name: other.name }));
    await loseConnection();
    listing(home);

    //* When
    await connectionReturns();

    //* Then
    expect(screen.queryByRole('radio', { name: other.name })).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Switch' })).toBeDisabled();
  });

  test('the switcher loads the list each time it opens', async () => {
    //* Given
    await showingAgents(other);
    await openSwitcher();
    await press('Close');
    listing(other, home, added);

    //* When
    await openSwitcher();

    //* Then
    expect(await screen.findByRole('radio', { name: added.name })).toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
  });

  test('neither list loads by pulling it down', async () => {
    //* Given
    await showingAgents(other);
    await openSwitcher();
    const before = phone.sent().length;

    //* When
    await pullToRefresh(screen.getByRole('radio', { name: other.name }));
    await press('Close');
    await pullToRefresh(await screen.findByTestId('agent-rows'));
    await phone.pass('1 second');

    //* Then
    expect(phone.sent()).toHaveLength(before);
  });
});

describe('a load time through midnight', () => {
  const justBefore = new Date(2026, 11, 21, 23, 58);

  const showingJustBeforeMidnight = async () => {
    vi.useFakeTimers();
    vi.setSystemTime(justBefore);
    await showingAgents(other);
  };

  /** Both lists loaded just before midnight, then the connection lost, with the agents' date showing. */
  const datedBeforeMidnight = async () => {
    const listen = vi.spyOn(AppState, 'addEventListener');
    await showingJustBeforeMidnight();
    await loseConnection();
    expect(date()).toHaveTextContent(/^Updated \D*(23|11):58/);
    return {
      /** The phone sleeps past midnight, when no timer runs, and the person opens the app again. */
      returnAfterMidnight: () =>
        act(() => {
          vi.setSystemTime(new Date(2026, 11, 22, 0, 5));
          for (const [event, listener] of listen.mock.calls)
            if (event === 'change') listener('active');
        }),
    };
  };

  test('says yesterday on the agents once the app is opened again', async () => {
    //* Given
    const { returnAfterMidnight } = await datedBeforeMidnight();

    //* When
    await returnAfterMidnight();

    //* Then
    expect(date()).toHaveTextContent(/^Updated yesterday, /);
  });

  test('says yesterday on the agents left open', async () => {
    //* Given
    await datedBeforeMidnight();

    //* When
    await phone.pass('2 minutes');

    //* Then
    expect(date()).toHaveTextContent(/^Updated yesterday, /);
  });

  test('says yesterday after a second midnight on agents that loaded again the evening before it', async () => {
    //* Given
    await showingJustBeforeMidnight();
    await phone.pass('1 day');
    await reloadAgents();
    await phone.pass('1 second');
    await loseConnection();
    expect(date()).toHaveTextContent(/^Updated \D*(23|11):58/);

    //* When
    await phone.pass('2 minutes');

    //* Then
    expect(date()).toHaveTextContent(/^Updated yesterday, /);
  });

  test('says yesterday on the page of an open agent', async () => {
    //* Given
    const { returnAfterMidnight } = await datedBeforeMidnight();
    await press(new RegExp(`^${agent.name}`));
    const page = within(await screen.findByTestId('agent-detail'));
    await phone.pass(dateDelay);
    expect(page.getByText(/^Updated /)).not.toHaveTextContent(/yesterday/);

    //* When
    await returnAfterMidnight();

    //* Then
    expect(page.getByText(/^Updated /)).toHaveTextContent(/^Updated yesterday, /);
  });

  test('says yesterday in the open switcher, in its date and its failure', async () => {
    //* Given
    const { returnAfterMidnight } = await datedBeforeMidnight();
    await press(`Workspace: ${home.name}. Switch workspace`);
    await phone.pass('5 seconds');
    expect(date()).not.toHaveTextContent(/yesterday/);
    expect(screen.getByText(/^This list is from /)).not.toHaveTextContent(/yesterday/);

    //* When
    await returnAfterMidnight();

    //* Then
    expect(date()).toHaveTextContent(/^Updated yesterday, /);
    expect(screen.getByText(/^This list is from yesterday, /)).toBeOnTheScreen();
  });
});

describe('two workspaces through an outage', () => {
  /** Both workspaces loaded, the other one last and shown, and then the connection lost. */
  const losingConnection = async () => {
    await showingAgents(other);
    phone.answer(agents, () => agentReply({ id: 'other-agent', name: 'Other agent' }));
    await switchWorkspace(home.name, other.name);
    await row('Other agent');
    await phone.disconnect();
  };

  test('stay readable with their date, and the switcher names the failure', async () => {
    //* Given
    await losingConnection();

    //* When
    await phone.pass(Duration.sum(parameters.pauseDelay, dateDelay));

    //* Then
    expect((await row('Other agent')).getByText('Idle')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
    await press(`Workspace: ${other.name}. Switch workspace`);
    await phone.pass('5 seconds');
    expect(
      await screen.findByText(/^You’re offline, or the server can’t be reached/),
    ).toBeOnTheScreen();
    await choose(home.name);
    await phone.pass('5 seconds');
    expect((await row(agent.name)).getByText('Idle')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
  });

  test('load only the one shown once connected, not the one loaded last', async () => {
    //* Given
    await losingConnection();
    await switchWorkspace(other.name, home.name);
    await phone.pass('5 seconds');
    const asked: Array<string | undefined> = [];
    phone.answer(agents, (request) => {
      asked.push(request.headers['x-workspace-id']);
      return agentReply({ status: 'working' });
    });

    //* When
    await connectionReturns();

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
    // The first load is answered before the next one is held.
    await screen.findByRole('button', { name: 'Check again' });
    const late = phone.hold(workspaces);
    await press('Check again');
    await act(() => late.asked);
    await act(async () => openUrl('/setup'));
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
    await press(/^Agents/);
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
    expect(routes()).toEqual(['Home', 'Agents']);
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
    expect(
      await screen.findByRole('button', { name: 'Agents, 1 agent · 1 idle' }),
    ).toBeOnTheScreen();
    expect(routes()).toEqual(['Home']);
    expect(await activeServer()).toBe(testServerUrl);
    expect([...secureStore.values()]).toContain(oldToken);
  });
});

describe('a new phone', () => {
  test('opens on the welcome page and sends nothing, after another left a reply pending', async () => {
    //* Given
    await showingAgents();
    const pending = phone.hold(agents);
    await reloadAgents();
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
