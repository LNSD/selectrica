/** @module-tag integration */
import { act, fireEvent, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { Effect } from 'effect';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { nothingChangedText } from '../../src/app/appearance/messages';
import { notLoadedYetText } from '../../src/app/workspace/messages';
import { parameters } from '../../src/client/parameters';
import { json } from '../../src/client/test-transport';
import { connectedTime } from '../../src/design/connection-notice';
import { space } from '../../src/design/space';
import { offlineDelay } from '../../src/services/connection-status';
import configReply from '../exchanges/fixtures/v0.19.2/OUT-001.json' with { type: 'json' };
import workspacesReply from '../exchanges/fixtures/v0.19.2/OUT-002.json' with { type: 'json' };
import agentsReply from '../exchanges/fixtures/v0.19.2/OUT-035.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import {
  inBar,
  listLoaded,
  menuLine,
  openFromMenu,
  openSwitcher,
  press,
  routes,
  scrollerOf,
  touchEvent,
} from './helpers';
import { navigation } from './render-app';
import { remembered, signedIn, testAccount } from './signed-in';

// The connection bar over the app's own services: what it says, for how long, and what the screen then leaves to it.
// The renderer lays nothing out, so where the bar sits and what a screen reader speaks aloud are device checks.

const account = vi.hoisted(() => ({ failing: false }));
vi.mock('../../src/app/account/screen', async (original) => {
  const { default: Account } = await original<typeof import('../../src/app/account/screen')>();
  return {
    default: () => {
      if (account.failing) throw new TypeError('fails to render');
      return <Account />;
    },
  };
});

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
const workspaces = '/api/workspaces';
const agents = '/api/agents';
const agentRow = `agent ${agentsReply.response.body[0].name}`;

const tryAgainControls = () =>
  screen.queryAllByRole('button', { name: /try again|refresh|check again/i });
/** Lets a failed request's repeats run out. */
const repeatsPass = () => phone.pass('5 seconds');

/** A signed-in phone showing its agents, with nothing of the workspace list still loading. */
const showingAgents = async (listed: ReadonlyArray<unknown> = workspacesReply.response.body) => {
  await signedIn();
  phone.answer(workspaces, () => json(200, listed));
  phone.answer(agents, () => json(200, agentsReply.response.body));
  await phone.start('/workspace');
  await screen.findByTestId(agentRow);
  await listLoaded();
};
/** The server away, with no word from the phone's network, and a try that found it so. */
const losingServer = async () => {
  await showingAgents();
  await phone.disconnect();
  // Opening the picker loads the list.
  await openSwitcher();
  await repeatsPass();
  await press('Close');
};

/** How far from the bottom of the screen the toast with these words is held. */
const heldAt = (words: string) => {
  let view: ReturnType<typeof screen.getByText> | null = screen.getByText(words);
  while (view !== null) {
    const { bottom } = StyleSheet.flatten(view.props.style) ?? {};
    if (typeof bottom === 'number') return bottom;
    view = view.parent;
  }
  throw new Error(`"${words}" is not held to the bottom.`);
};

/**
 * Slides a finger down over the bar, 80 high here, by `distance`, and lifts it. The renderer has no touches, so this
 * sends what React Native's responder system would. Returns whether the bar took the drag.
 */
const slideDown = async (distance: number) => {
  await fireEvent.layout(screen.getByTestId('connection-bar'), { width: 360, height: 80 });
  const bar = screen.getByTestId('connection-bar').props;
  const start = { x: 0, y: 0, time: 1 };
  // The bar takes the drag at 10, and measures the slide from there.
  const taken = { x: 0, y: 10, time: 101 };
  const first = touchEvent(taken, start, start);
  const end = touchEvent({ x: 0, y: 10 + distance, time: 201 }, start, taken);
  bar.onStartShouldSetResponderCapture(touchEvent(start, start, start));
  bar.onMoveShouldSetResponderCapture(first);
  if (!bar.onMoveShouldSetResponder(first)) return false;
  await act(() => bar.onResponderGrant(first));
  await act(() => bar.onResponderMove(end));
  await act(() => bar.onResponderRelease(end));
  return true;
};

const announced = () => vi.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.flat();

beforeEach(() => {
  vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(async () => {
  await phone.reset();
  account.failing = false;
  vi.restoreAllMocks();
});

describe('the connection bar with the server away', () => {
  test('is the one place that says so and tries again, over the saved agents and their date', async () => {
    await losingServer();

    expect(screen.getByLabelText('Server unreachable. Check VPN or server.')).toBeOnTheScreen();
    expect(screen.getByTestId(agentRow)).toBeOnTheScreen();
    expect(screen.getByText(/^Saved (?!copies)/)).toBeOnTheScreen();
    expect(screen.queryByText(/cannot be reached/)).not.toBeOnTheScreen();
    expect(tryAgainControls()).toHaveLength(1);
  });

  test('says "Connected" once after a try that succeeds, then leaves', async () => {
    //* Given
    await losingServer();
    phone.reconnect();

    //* When
    await press('Try again');

    //* Then
    expect(await screen.findByText('Connected')).toBeOnTheScreen();
    expect(screen.queryByText('Server unreachable')).not.toBeOnTheScreen();
    await phone.pass(connectedTime - 500);
    expect(screen.getByText('Connected')).toBeOnTheScreen();
    await phone.pass('1 second');
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
    expect(announced()).toEqual(['Server unreachable. Check VPN or server.', 'Connected']);
  });

  test('stays as it was after a try that fails, and speaks the result once', async () => {
    //* Given
    await losingServer();

    //* When
    await press('Try again');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
    await repeatsPass();

    //* Then
    expect(screen.getByText('Server unreachable')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
    expect(announced()).toEqual([
      'Server unreachable. Check VPN or server.',
      'Server unreachable. Check VPN or server.',
    ]);
  });

  test('stays up through an agent, the workspace picker and the account, with nothing said twice', async () => {
    await losingServer();
    await userEvent.press(screen.getByTestId(agentRow));
    const detail = within(await screen.findByTestId('agent-detail'));
    expect(detail.getByText(/^Saved (?!copies)/)).toBeOnTheScreen();
    expect(screen.getAllByText('Server unreachable')).toHaveLength(1);
    expect(tryAgainControls()).toHaveLength(1);
    await act(async () => navigation.goBack());
    await act(async () => navigation.navigate('SwitchWorkspace'));
    await repeatsPass();
    expect(screen.getAllByText('Server unreachable')).toHaveLength(1);
    expect(tryAgainControls()).toHaveLength(1);
    await act(async () => navigation.goBack());
    await act(async () => navigation.navigate('Account'));
    expect(screen.getAllByText('Server unreachable')).toHaveLength(1);
    expect(announced()).toEqual(['Server unreachable. Check VPN or server.']);
  });
});

describe('the words of the connection bar', () => {
  const barWords = 'Server unreachable. Check VPN or server.';
  const card = () => screen.getByTestId('connection-status').props.accessibilityLabel;
  /** The server away, and the Connection screen opened from the bar on the agents. */
  const openedFromBar = async () => {
    phone.answer('/api/config', () => json(200, configReply.response.body));
    phone.answer('/readyz', () => json(200, { status: 'ok' }));
    phone.answer('/api/me', () => json(200, testAccount));
    await losingServer();
    await press(barWords);
    await screen.findByTestId('connection-status');
  };

  test('open the Connection screen, which tells the same in place of the bar', async () => {
    await openedFromBar();

    expect(card()).toMatch(/^multica\.test, server unreachable, last reached today at 09:00/);
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
    expect(tryAgainControls()).toHaveLength(1);
    await act(async () => navigation.goBack());
    expect(screen.getByTestId(agentRow)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: barWords })).toBeOnTheScreen();
  });

  test('are gone after a check there that passes: "Connected" shows once on the way back, then leaves', async () => {
    //* Given
    await openedFromBar();
    phone.reconnect();
    await press('Check again');
    await waitFor(() => expect(card()).toMatch(/^multica\.test, connected/));
    await phone.pass(connectedTime * 2);

    //* When
    await act(async () => navigation.goBack());

    //* Then
    expect(screen.getByText('Connected')).toBeOnTheScreen();
    expect(screen.queryByText('Server unreachable')).not.toBeOnTheScreen();
    await phone.pass(connectedTime + 500);
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
    expect(announced().filter((words) => words === 'Connected')).toHaveLength(1);
  });

  test('stay after a check there that fails', async () => {
    //* Given
    await openedFromBar();

    //* When
    await press('Check again');
    await screen.findByText("Couldn't reach the server");
    await act(async () => navigation.goBack());

    //* Then
    expect(screen.getByRole('button', { name: barWords })).toBeOnTheScreen();
  });

  test('open nothing once signed out, where the one step is to sign in again', async () => {
    //* Given
    await showingAgents();
    phone.answer(workspaces, () => json(401, {}));
    await openSwitcher();

    //* When
    await screen.findByRole('heading', { name: 'Sign in again' });
    await act(async () => navigation.goBack());

    //* Then
    expect(screen.getByLabelText('Signed out. Saved copies only.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Signed out/ })).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeOnTheScreen();
  });
});

describe('the connection bar telling a problem', () => {
  test('is not slid away', async () => {
    await losingServer();
    expect(await slideDown(60)).toBe(false);
    expect(screen.getByText('Server unreachable')).toBeOnTheScreen();
  });

  test('alone says that a first load took too long, and alone tries again', async () => {
    //* Given
    await signedIn();
    phone.answer(workspaces, () => json(200, workspacesReply.response.body));
    phone.answer(agents, () => Effect.never);
    await phone.start('/workspace');

    //* When
    await phone.pass(parameters.waitLimit);
    await phone.pass('1 second');

    //* Then
    expect(screen.getByText('Server problem')).toBeOnTheScreen();
    expect(screen.getByText('Nothing saved for this screen')).toBeOnTheScreen();
    expect(screen.queryByText(/took too long/)).not.toBeOnTheScreen();
    expect(tryAgainControls()).toHaveLength(1);
  });

  test('alone tries again on an account with no workspace', async () => {
    //* Given
    await signedIn();
    phone.answer(workspaces, () => json(200, []));
    await phone.start();
    await screen.findByText('No workspace on this server');
    await phone.disconnect();

    //* When
    await press('Check again');
    await repeatsPass();

    //* Then
    expect(inBar('Server unreachable')).toBeOnTheScreen();
    expect(tryAgainControls()).toHaveLength(1);
  });

  test('alone tries again when no workspace could be read', async () => {
    //* Given
    await signedIn();
    phone.answer(workspaces, () => json(200, [{ id: 7 }]));
    await phone.start();
    await screen.findByText('Your workspaces could not be shown');
    expect(tryAgainControls()).toHaveLength(1);

    //* When
    await phone.network('none');
    await phone.pass(offlineDelay);

    //* Then
    expect(inBar('Phone offline')).toBeOnTheScreen();
    expect(tryAgainControls()).toHaveLength(1);
  });
});

describe('a screen that fails to render with the server away', () => {
  test('keeps the bar under its message', async () => {
    //* Given
    await losingServer();
    // React reports a caught error on the console as well.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    account.failing = true;

    //* When
    await act(async () => navigation.navigate('Account'));

    //* Then
    expect(screen.getByText("Couldn't show this screen")).toBeOnTheScreen();
    expect(screen.getByText('Server unreachable')).toBeOnTheScreen();
  });
});

describe('a toast that stays, on a screen with the connection bar', () => {
  test('sits above the bar', async () => {
    //* Given
    await losingServer();
    await act(() => navigation.navigate('Settings'));
    await fireEvent.layout(screen.getByTestId('connection-bar'), { width: 360, height: 96 });
    await act(() => navigation.navigate('Catalogue'));
    await press('Error toast');

    //* When
    await act(() => navigation.goBack());
    await phone.pass('1 second');

    //* Then
    expect(heldAt("Couldn't copy diagnostics")).toBe(space[4] + 96 + space[2]);
  });
});

describe('the connection bar with the phone offline', () => {
  test('turns to the server, then to "Connected", as the network returns, with no tap', async () => {
    //* Given
    await showingAgents();
    await phone.disconnect();
    await phone.network('none');
    await phone.pass(offlineDelay);
    expect(screen.getByLabelText('Phone offline. Saved copies only.')).toBeOnTheScreen();

    //* When
    await phone.network('wifi');
    await repeatsPass();

    //* Then
    expect(screen.getByText('Server unreachable')).toBeOnTheScreen();
    phone.reconnect();
    await phone.network('none');
    await phone.pass(offlineDelay);
    await phone.network('wifi');
    await phone.pass('500 millis');
    expect(screen.getByText('Connected')).toBeOnTheScreen();
  });

  test('dates every saved copy at once, and marks the workspace with no saved agents', async () => {
    //* Given
    const [first] = workspacesReply.response.body;
    await showingAgents([first, { ...first, id: 'beta', name: 'Beta', slug: 'beta' }]);
    await repeatsPass();
    expect(screen.queryByText(/^Saved (?!copies)/)).not.toBeOnTheScreen();

    //* When
    await phone.disconnect();
    await phone.network('none');
    await phone.pass(offlineDelay);

    //* Then
    const dated = (copies = 1) => {
      expect(inBar('Phone offline')).toBeOnTheScreen();
      expect(screen.getAllByText(/^(Saved|· saved) (?!copies)/)).toHaveLength(copies);
      expect(tryAgainControls()).toHaveLength(1);
    };
    dated();
    await userEvent.press(screen.getByTestId(agentRow));
    await screen.findByTestId('agent-detail');
    dated();
    await act(async () => navigation.goBack());
    await act(async () => navigation.goBack());
    expect(routes()).toEqual(['Places:Team']);
    // Once for the view, and the rows of the menu keep their counts.
    dated();
    expect(await menuLine(/^Agents/)).toMatch(/^Agents, \d+ agent/);
    await openSwitcher();
    dated();
    // The picker reads which workspaces have saved agents as it opens.
    expect(await screen.findByText(notLoadedYetText)).toBeOnTheScreen();
  });

  test('stays away before the first sign-in, where nothing is saved and nothing can be tried again', async () => {
    //* Given
    await phone.start();
    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    // By now the app listens to the phone's network, whose fake tells a change only once.
    await repeatsPass();

    //* When
    await phone.network('none');
    await phone.pass(offlineDelay);
    await repeatsPass();

    //* Then
    expect(screen.getByText('Multica Cloud')).toBeOnTheScreen();
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
  });

  test('says of a screen with no copy only that nothing is saved', async () => {
    await signedIn();
    await phone.disconnect();
    await phone.start('/workspace/team');
    // By now the app listens to the phone's network, whose fake tells a change only once.
    await repeatsPass();
    expect(inBar('Server unreachable')).toBeOnTheScreen();
    await phone.network('none');
    await phone.pass(offlineDelay);
    await repeatsPass();

    expect(screen.getByText('Nothing saved for this screen')).toBeOnTheScreen();
    expect(inBar('Phone offline')).toBeOnTheScreen();
    expect(tryAgainControls()).toHaveLength(1);
  });
});

describe('the connection bar on the pages of Settings with the phone offline', () => {
  const offline = 'Phone offline. Saved copies only.';
  /** The room a page keeps under its last row, which the one with these words is on. */
  const roomUnder = (words: string) =>
    StyleSheet.flatten(scrollerOf(screen.getByText(words)).props.contentContainerStyle)
      .paddingBottom;
  /** Loses the network, for as long as the app takes to say so to someone signed in. */
  const cutOff = async () => {
    await phone.disconnect();
    await phone.network('none');
    await phone.pass(offlineDelay);
  };
  /** A signed-in phone started on `at`, which then loses its network. */
  const cutOffOn = async (at: string, words: string) => {
    await signedIn();
    phone.answer(workspaces, () => json(200, workspacesReply.response.body));
    phone.answer(agents, () => json(200, agentsReply.response.body));
    await phone.start(at);
    await phone.pass('1 second');
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
    const room = roomUnder(words);
    await cutOff();
    return room;
  };

  test.each([
    ['Appearance', '/settings/appearance', nothingChangedText],
    ['About', '/about', 'Version'],
  ])('shows on %s, which can be scrolled clear of it', async (_, at, words) => {
    const before = await cutOffOn(at, words);

    expect(screen.getByLabelText(offline)).toBeOnTheScreen();
    await fireEvent.layout(screen.getByTestId('connection-bar'), { width: 336, height: 40 });
    expect(roomUnder(words)).toBeGreaterThanOrEqual(before + 40);
  });

  test('stays on Appearance through a change of the style', async () => {
    await cutOffOn('/settings/appearance', nothingChangedText);

    for (const style of ['Material', 'Floating']) {
      await userEvent.press(screen.getByRole('radio', { name: style }));
      expect(screen.getByRole('radio', { name: style })).toBeChecked();
      expect(screen.getByLabelText(offline)).toBeOnTheScreen();
    }
  });

  test.each([
    ['Appearance', 'a fresh phone', '/settings/appearance', undefined],
    ['About', 'a fresh phone', '/about', undefined],
    ['Appearance', 'a server never signed in to', '/settings/appearance', remembered],
    ['About', 'a server never signed in to', '/about', remembered],
  ])('stays away from %s on %s, where no copy is saved', async (name, _, at, prepare) => {
    //* Given
    await prepare?.();
    await phone.start(at);
    await phone.pass('1 second');

    //* When
    await cutOff();

    //* Then
    expect(routes()?.slice(-1)).toEqual([name]);
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
  });

  test('is on none of Connection, the diagnostics and an entry of theirs', async () => {
    await cutOffOn('/about', 'Version');
    expect(screen.getByLabelText(offline)).toBeOnTheScreen();

    for (const [name, open] of [
      ['Connection', () => navigation.navigate('Connection')],
      ['Diagnostics', () => navigation.navigate('Diagnostics')],
      ['DiagnosticsEntry', () => navigation.navigate('DiagnosticsEntry', { entry: '0' })],
    ] as const) {
      await act(async () => open());
      expect(routes()?.slice(-1)).toEqual([name]);
      expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
    }
  });
});

describe('a network that returns', () => {
  test('loads a screen with nothing saved, with no tap', async () => {
    //* Given
    await signedIn();
    await phone.disconnect();
    await phone.start('/workspace/team');
    // By now the app listens to the phone's network, whose fake tells a change only once.
    await repeatsPass();
    expect(inBar('Server unreachable')).toBeOnTheScreen();
    await phone.network('none');
    await repeatsPass();
    expect(screen.getByText('Nothing saved for this screen')).toBeOnTheScreen();
    phone.reconnect();
    phone.answer(workspaces, () => json(200, workspacesReply.response.body));
    phone.answer(agents, () => json(200, agentsReply.response.body));

    //* When
    await phone.network('wifi');
    await repeatsPass();

    //* Then
    await openFromMenu(/^Agents, /);
    expect(screen.getByTestId(agentRow)).toBeOnTheScreen();
  });

  test('refreshes the saved agents with no tap, before live updates are back', async () => {
    //* Given
    const [agent] = agentsReply.response.body;
    await showingAgents();
    await phone.disconnect();
    await phone.network('none');
    await repeatsPass();
    expect(screen.getByTestId(agentRow)).toHaveAccessibleName(/, Idle\b/);
    phone.reconnect({ live: false });
    phone.answer(agents, () => json(200, [{ ...agent, status: 'working', runtime_bound: true }]));
    phone.answer('/api/agent-task-snapshot', () =>
      json(200, [{ id: 'task', agent_id: agent.id, status: 'running' }]),
    );

    //* When
    await phone.network('wifi');
    await repeatsPass();

    //* Then
    expect(screen.getByTestId(agentRow)).toHaveAccessibleName(/, Working\b/);
  });
});

describe('"Connected"', () => {
  const connectedAgain = async () => {
    await losingServer();
    phone.reconnect();
    await press('Try again');
    await screen.findByText('Connected');
  };

  test('leaves at once when a screen reader dismisses it', async () => {
    await connectedAgain();
    const connected = screen.getByLabelText('Connected');
    expect(connected.props.accessibilityActions).toEqual([{ name: 'dismiss', label: 'Dismiss' }]);
    await fireEvent(connected, 'accessibilityAction', {
      nativeEvent: { actionName: 'dismiss' },
    });
    await phone.pass('300 millis');
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
  });

  test('leaves at once when it is slid down past half its height', async () => {
    await connectedAgain();
    expect(await slideDown(60)).toBe(true);
    await phone.pass('300 millis');
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
  });

  test('is not said at a start with a working connection', async () => {
    await showingAgents();
    expect(screen.queryByTestId('connection-bar')).not.toBeOnTheScreen();
  });
});
