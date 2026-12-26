/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
import { Profiler, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { appClientLayer, json, transportFailure } from '../../src/client/test-transport';
import { colorsOf } from '../../src/design/palette';
import { inBar, press, touchEvent } from './helpers';
import { navigation, renderApp } from './render-app';
import { signedIn } from './signed-in';

// Only the transport is replaced. Each workspace answers with one agent named after it, so a row tells whose it is.
const named = (id: string, name: string) => ({ id, name, slug: id });
const acme = named('acme', 'Acme');
const beta = named('beta', 'Beta');
const gamma = named('gamma', 'Gamma');

/** The one idle agent of a workspace. */
const idle = (id: string) => ({
  id,
  workspace_id: id,
  name: `${id} agent`,
  status: 'idle',
  runtime_bound: true,
});
const working = (name: string) => ({ ...idle('beta'), id: name, name, status: 'working' });

const stub = {
  offline: false,
  listFails: false,
  listStatus: 500,
  list: [acme] as ReadonlyArray<unknown>,
  /** The agents of each workspace, in place of its one idle agent. */
  agents: {} as Readonly<Record<string, ReadonlyArray<unknown>>>,
  /** The computers of each workspace, by whether each is online; none unless set. */
  computers: {} as Readonly<Record<string, ReadonlyArray<'online' | 'offline'>>>,
  asked: [] as Array<string>,
};
const stubClient = appClientLayer((request) => {
  if (stub.offline) return transportFailure(request);
  if (request.url.endsWith('/api/runtimes'))
    return json(
      200,
      (stub.computers[request.headers['x-workspace-id'] ?? ''] ?? []).map((status, at) => ({
        id: `r${at}`,
        name: `Claude (host-${at})`,
        runtime_mode: 'local',
        status,
      })),
    );
  if (!request.url.endsWith('/api/agents'))
    return stub.listFails ? json(stub.listStatus, {}) : json(200, stub.list);
  const id = request.headers['x-workspace-id'] ?? '';
  stub.asked.push(id);
  return json(200, stub.agents[id] ?? [idle(id)]);
});

const start = () => renderApp({ initialUrl: '/workspace', client: stubClient });
const restart = async () => {
  await cleanup();
  await start();
};
/** In steps: the phone's stores answer in real time, and one long step can end before they have. */
const pass = async (milliseconds: number) => {
  for (let left = milliseconds; left > 0; left -= 250)
    await act(() => vi.advanceTimersByTimeAsync(Math.min(left, 250)));
};
/** Lets a switch settle and its load end. */
const settle = () => pass(1_000);
/** Lets a failed attempt's repeats run out, as their delays pass. */
const repeatsPass = () => pass(5_000);

const bar = (name: string) =>
  screen.findByRole('button', { name: `Workspace: ${name}. Switch workspace` });
const agentOf = (id: string) => `agent ${id} agent`;
const row = (name: string) => screen.getByRole('radio', { name });
const openPicker = async () => {
  await userEvent.press(await screen.findByRole('button', { name: /^Workspace: / }));
  await screen.findByRole('button', { name: 'Close' });
};

const barWidth = 200;

type Point = readonly [x: number, y: number];

/** How a finger's events reach the app: within `act`, unless a test looks at each state drawn on the way. */
const hand: { does: (move: () => void) => PromiseLike<void> } = { does: act };

/**
 * Moves a finger over the bar through `path` in `duration`, then lifts it at `liftedAt`, holds it, or has the system or
 * the list take it over. The renderer has no touches, so this sends what React Native's responder system would, each event with
 * the position before it: the button under the finger holds the touch from its start to the lift, unless the bar asks
 * for the drag. `fireEvent` sends a responder event only to a view that asks for the touch at its start, which the bar
 * does not. Returns whether the bar asked.
 */
const dragAlong = async (
  path: ReadonlyArray<Point>,
  duration: number,
  ending: 'lifted' | 'held' | 'taken' = 'lifted',
  liftedAt = path.at(-1) ?? ([0, 0] as const),
) => {
  await fireEvent(screen.getByTestId('workspace-names'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: barWidth, height: 56 } },
  });
  const area = screen.getByTestId('workspace-bar').props;
  const button = screen.getByRole('button', { name: /^Workspace: / }).props;
  const points = [...path, liftedAt];
  const last = path.length - 1;
  const timeOf = (index: number) => 1 + (duration * index) / last;
  const touchAt = (index: number) => {
    const [x, y] = points[index] ?? [0, 0];
    return { x, y, time: timeOf(index) };
  };
  // The finger starts at the origin, as the first point of every path is.
  const event = (index: number) =>
    touchEvent(touchAt(index), { x: 0, y: 0, time: timeOf(0) }, touchAt(Math.max(0, index - 1)));
  area.onStartShouldSetResponderCapture(event(0));
  await hand.does(() => button.onResponderGrant(event(0)));
  let asked = false;
  for (let index = 1; index <= last; index += 1) {
    const moved = event(index);
    if (!asked) {
      area.onMoveShouldSetResponderCapture(moved);
      asked = area.onMoveShouldSetResponder(moved);
      if (asked) {
        await hand.does(() => button.onResponderTerminate(moved));
        await hand.does(() => area.onResponderGrant(moved));
      }
    }
    await hand.does(() => (asked ? area : button).onResponderMove(moved));
  }
  const holder = asked ? area : button;
  if (ending === 'lifted') await hand.does(() => holder.onResponderRelease(event(last + 1)));
  if (ending === 'taken') await hand.does(() => holder.onResponderTerminate(event(last + 1)));
  return asked;
};
/** Drags a finger straight over the bar, slowly, and rests it there before it ends. */
const drag = (dx: number, dy: number, ending?: 'lifted' | 'held' | 'taken') =>
  dragAlong(
    [
      [0, 0],
      [dx, dy],
      [dx, dy],
    ],
    4_000,
    ending,
  );
/** Where the bar draws a name, in points from where the one at rest is. */
const placeOf = (name: string) => {
  let view = within(screen.getByTestId('workspace-names')).getByText(name).parent;
  while (view !== null) {
    const { transform } = StyleSheet.flatten(view.props.style) ?? {};
    if (Array.isArray(transform)) return transform[0].translateX;
    view = view.parent;
  }
  throw new Error(`"${name}" is not placed`);
};
/** Whether the part of the screen's list that stays in view as it scrolls is the bar. */
const barIsPinned = () => {
  let list = screen.getByTestId('workspace-bar').parent;
  while (list !== null && list.props.stickyHeaderIndices === undefined) list = list.parent;
  const [content] = list?.children ?? [];
  if (list === null || content === undefined || typeof content === 'string') return false;
  const pinned = content.children[list.props.stickyHeaderIndices[0]];
  if (pinned === undefined || typeof pinned === 'string') return false;
  return within(pinned).queryByTestId('workspace-bar') !== null;
};
const swipeLeft = () => drag(-120, 4);
const swipeRight = () => drag(120, 4);

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
  vi.restoreAllMocks();
});

beforeEach(async () => {
  Object.assign(stub, {
    offline: false,
    listFails: false,
    listStatus: 500,
    list: [acme, beta, gamma],
    agents: {},
    computers: {},
    asked: [],
  });
  await signedIn();
});

/** The app open on Acme, its agents shown. */
const onAcme = async () => {
  await start();
  await bar('Acme');
  await screen.findByTestId(agentOf('acme'));
};

describe('the workspace bar', () => {
  test('stays in view as the agents scroll, also below a notice', async () => {
    await onAcme();
    expect(barIsPinned()).toBe(true);

    stub.list = [beta, gamma];
    // Opening the picker loads the list.
    await openPicker();
    await settle();
    await press('Close');
    expect(screen.getByText('“Acme” is no longer available to you.')).toBeOnTheScreen();
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(barIsPinned()).toBe(true);
  });

  test('shows the workspace’s initial in upper case, as its row in the picker does', async () => {
    stub.list = [named('acme', 'acme'), named('beta', 'beta')];
    await start();
    expect(within(await bar('acme')).getByText('A')).toBeOnTheScreen();
    await openPicker();
    expect(within(row('acme, Shown now')).getByText('A')).toBeOnTheScreen();
    expect(within(row('beta')).getByText('B')).toBeOnTheScreen();
  });
});

describe('the workspace bar’s height', () => {
  const longName = 'a-workspace-name-too-long-for-the-line-it-has-beside-switch';
  const names = () => within(screen.getByTestId('workspace-names'));

  test('is one line of name for every workspace, also in the middle of a swipe', async () => {
    stub.list = [acme, named('long', longName), gamma];
    await onAcme();
    await drag(-60, 4, 'held');
    for (const name of ['Acme', longName, 'Gamma'])
      expect(names().getByText(name).props.numberOfLines).toBe(1);
    expect(screen.queryByTestId('workspace-bar-height')).not.toBeOnTheScreen();
  });

  test('has room for a slug on every workspace of a list that shows one', async () => {
    stub.list = [acme, named('beta', 'Twin'), named('gamma', 'Twin')];
    await onAcme();
    expect(names().queryByText('acme')).not.toBeOnTheScreen();
    // A blank name and a blank slug. The query trims text unless told not to.
    const height = within(screen.getByTestId('workspace-bar-height'));
    expect(height.getAllByText(/^\s$/, { normalizer: (text) => text })).toHaveLength(2);
    expect(screen.getByTestId('workspace-names')).toHaveStyle({ alignItems: 'center' });
    await swipeLeft();
    await settle();
    expect(names().getByText('beta').props.numberOfLines).toBe(1);
    expect(screen.getByTestId('workspace-bar-height')).toBeOnTheScreen();
  });
});

describe('a swipe on the workspace bar', () => {
  test('shows the next or the previous workspace and wraps at the ends', async () => {
    await onAcme();
    await swipeRight();
    await settle();
    expect(await bar('Gamma')).toBeOnTheScreen();
    await swipeLeft();
    await settle();
    expect(await bar('Acme')).toBeOnTheScreen();
    await swipeLeft();
    await settle();
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Agents');
  });

  test('shows only the new workspace’s saved agents, offline too', async () => {
    await onAcme();
    await swipeLeft();
    await settle();
    expect(await screen.findByTestId(agentOf('beta'))).toBeOnTheScreen();

    stub.offline = true;
    await restart();
    expect(await screen.findByTestId(agentOf('beta'))).toBeOnTheScreen();
    await swipeRight();
    expect(await screen.findByTestId(agentOf('acme'))).toBeOnTheScreen();
    expect(screen.queryByTestId(agentOf('beta'))).not.toBeOnTheScreen();
    await repeatsPass();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
  });

  test('moves the name with the finger, and the next one in beside it', async () => {
    await onAcme();
    await drag(-60, 4, 'held');
    expect(placeOf('Acme')).toBe(-60);
    expect(placeOf('Beta')).toBe(barWidth - 60);
  });

  test('loads only the workspace the person stops on', async () => {
    await onAcme();
    stub.asked = [];
    await swipeLeft();
    await swipeLeft();
    await settle();
    expect(await bar('Gamma')).toBeOnTheScreen();
    expect(stub.asked).toEqual(['gamma']);
  });

  test('taken straight back to where it began switches nothing, however fast', async () => {
    await onAcme();
    const path = [0, -40, -80, -40, 0].map((x): Point => [x, 0]);
    expect(await dragAlong(path, 64)).toBe(true);
    await settle();
    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('is measured to where the finger lifts, not to a last move Android guessed too far', async () => {
    await onAcme();
    const path = [0, -40, -80, -40, 25].map((x): Point => [x, 0]);
    expect(await dragAlong(path, 64, 'lifted', [0, 0])).toBe(true);
    await settle();
    expect(await bar('Acme')).toBeOnTheScreen();
  });

  test('that the system interrupts switches nothing', async () => {
    await onAcme();
    await drag(-120, 0, 'taken');
    await settle();
    expect(await bar('Acme')).toBeOnTheScreen();
    expect(await screen.findByTestId(agentOf('acme'))).toBeOnTheScreen();
  });

  test('is not taken from a vertical drag', async () => {
    await onAcme();
    expect(await drag(10, 120, 'taken')).toBe(false);
    expect(await drag(-20, 4, 'taken')).toBe(true);
  });

  test('does nothing with one workspace, not even what a tap does', async () => {
    stub.list = [acme];
    await onAcme();
    await swipeLeft();
    await settle();
    expect(navigation.getCurrentRoute()?.name).toBe('Agents');
    expect(await bar('Acme')).toBeOnTheScreen();
  });
});

describe('the picker', () => {
  test('selects on a tap, and only its button switches, by the workspace’s name', async () => {
    await onAcme();
    await openPicker();
    expect(screen.getByRole('button', { name: 'Switch' })).toBeDisabled();

    await userEvent.press(row('Beta'));
    expect(row('Beta')).toHaveStyle({ backgroundColor: colorsOf('L').selected });
    expect(row('Acme, Shown now')).not.toHaveStyle({ backgroundColor: colorsOf('L').selected });
    expect(navigation.getCurrentRoute()?.name).toBe('SwitchWorkspace');

    await press('Switch to Beta');
    expect(await bar('Beta')).toBeOnTheScreen();
    expect(await screen.findByTestId(agentOf('beta'))).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Agents');
  });

  test('closes with nothing changed, whatever was selected', async () => {
    await onAcme();
    await openPicker();
    await userEvent.press(row('Beta'));
    await press('Close');
    expect(await bar('Acme')).toBeOnTheScreen();
    await openPicker();
    expect(row('Acme, Shown now')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Switch' })).toBeDisabled();
  });

  test('offline says so once and marks only what was never loaded, which can still be switched to', async () => {
    await onAcme();
    await settle();
    await swipeLeft();
    await settle();
    await openPicker();
    expect(screen.queryByText('Not loaded yet')).not.toBeOnTheScreen();

    stub.offline = true;
    await restart();
    await openPicker();
    await repeatsPass();
    expect(screen.getAllByText('Server unreachable')).toHaveLength(1);
    expect(row('Acme')).toBeOnTheScreen();
    expect(row('Beta, Shown now')).toBeOnTheScreen();
    expect(screen.getAllByText('Not loaded yet')).toHaveLength(1);

    await userEvent.press(row('Gamma, Not loaded yet'));
    await press('Switch to Gamma');
    expect(await bar('Gamma')).toBeOnTheScreen();
    expect(screen.queryByTestId(agentOf('beta'))).not.toBeOnTheScreen();
  });

  test('follows the connection as it is when it opens, though the app never restarted', async () => {
    await onAcme();
    await settle();
    stub.offline = true;
    await swipeLeft();
    await settle();
    await openPicker();
    await repeatsPass();
    expect(screen.getAllByText('Server unreachable')).toHaveLength(1);
    expect(row('Beta, Shown now Not loaded yet')).toBeOnTheScreen();
    expect(row('Gamma, Not loaded yet')).toBeOnTheScreen();

    await press('Close');
    stub.offline = false;
    await openPicker();
    await settle();
    expect(screen.queryByText('Server unreachable')).not.toBeOnTheScreen();
    expect(screen.queryByText('Not loaded yet')).not.toBeOnTheScreen();
  });

  test('tells that the list failed to refresh in the bar alone, on the agents and on the list', async () => {
    stub.listFails = true;
    stub.list = [acme, beta];
    await start();
    await repeatsPass();
    stub.listFails = false;
    await press('Try again');
    await bar('Acme');
    stub.listFails = true;
    await openPicker();
    await repeatsPass();
    expect(screen.getAllByText('Server problem')).toHaveLength(1);
    expect(screen.queryByText('This list may be out of date.')).not.toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: /refresh|try again/i })).toHaveLength(1);
    await press('Close');
    await bar('Acme');
    expect(inBar('Server problem')).toBeOnTheScreen();
  });

  test('says itself that the list may be out of date when the server refused it', async () => {
    await onAcme();
    Object.assign(stub, { listFails: true, listStatus: 429 });
    await openPicker();
    await settle();
    expect(screen.getByText('This list may be out of date.')).toBeOnTheScreen();
    expect(screen.queryByText('Server problem')).not.toBeOnTheScreen();
  });

  test('loads the list again by “Try again” after it failed', async () => {
    stub.list = [acme, beta];
    await onAcme();
    stub.listFails = true;
    await openPicker();
    await repeatsPass();
    expect(screen.getByText('Server problem')).toBeOnTheScreen();
    stub.listFails = false;
    stub.list = [acme, beta, gamma];

    await press('Try again');
    expect(await screen.findByRole('radio', { name: /^Gamma/ })).toBeOnTheScreen();
    // The bar tells the end of the whole try, which the other lists' loads may outlast this one's.
    await waitFor(() => expect(screen.queryByText('Server problem')).not.toBeOnTheScreen());
  });

  test('says that a workspace could not be shown, beside the others', async () => {
    stub.list = [acme, { id: 7 }, beta];
    await onAcme();
    await openPicker();
    expect(row('Beta')).toBeOnTheScreen();
    expect(screen.getAllByText('This item could not be shown.')).toHaveLength(1);
  });

  test('stops marking a workspace once its agents load behind the picker, though the list still fails', async () => {
    await onAcme();
    await settle();
    stub.listFails = true;
    await restart();
    await bar('Acme');
    await repeatsPass();
    await swipeLeft();
    await openPicker();
    expect(row('Beta, Shown now Not loaded yet')).toBeOnTheScreen();
    await settle();
    expect(row('Beta, Shown now')).toBeOnTheScreen();
    expect(row('Gamma, Not loaded yet')).toBeOnTheScreen();
  });

  test('teaches the swipe only with more than one workspace', async () => {
    await onAcme();
    await openPicker();
    expect(screen.getByText(/^Tip: swipe/)).toBeOnTheScreen();

    stub.list = [acme];
    await restart();
    await settle();
    await openPicker();
    expect(screen.queryByText(/^Tip: swipe/)).not.toBeOnTheScreen();
  });
});

/** What is told of each commit of the app under `Recorded`. */
const commits = { told: () => {} };
const Recorded = ({ children }: { readonly children: ReactNode }) => (
  // Told after the commit, before the next.
  <Profiler id="app" onRender={() => queueMicrotask(() => commits.told())}>
    {children}
  </Profiler>
);

/**
 * Runs `change` and lets the app take it in with React drawing every state on the way, as it does on a phone. Under
 * `act` it draws only the last one.
 */
const drawingEachState = async (change: () => unknown) => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  hand.does = async (move) => move();
  try {
    await change();
    await vi.advanceTimersByTimeAsync(1_000);
  } finally {
    hand.does = act;
    environment.IS_REACT_ACT_ENVIRONMENT = true;
  }
};

describe('the buttons on Home', () => {
  // Before the app closes, which commits once more with nothing on screen to read.
  afterEach(() => {
    commits.told = () => {};
  });

  const onAcmeLine = '1 agent · 1 idle';
  const onAcmeComputers = '1 offline · 1 computer';

  /** Home open on Acme, with what each commit since then drew: the workspace named, and each button's line. */
  const recordingHome = async () => {
    const drawn: Array<{ readonly named: string; readonly lines: string }> = [];
    const label = (name: RegExp) =>
      screen.queryByRole('button', { name })?.props.accessibilityLabel ?? '';
    await renderApp({ client: stubClient, wrapper: Recorded });
    commits.told = () => {
      drawn.push({ named: label(/^Workspace: /), lines: label(/^Agents/) + label(/^Runtimes/) });
    };
    await screen.findByRole('button', { name: `Agents, ${onAcmeLine}` });
    await screen.findByRole('button', { name: `Runtimes, ${onAcmeComputers}` });
    await settle();
    return drawn;
  };

  const switches = {
    'a switch': async () => {
      await openPicker();
      await userEvent.press(row('Beta'));
      const { onClick } = screen.getByRole('button', { name: 'Switch to Beta' }).props;
      return () => onClick({ persist: () => {}, stopPropagation: () => {}, nativeEvent: {} });
    },
    'a swipe': async () => async () => {
      await swipeLeft();
    },
  };

  test.each(Object.entries(switches))(
    'after %s never shows the previous workspace’s lines, not for one commit',
    async (_name, prepare) => {
      stub.agents = { beta: [working('one'), working('two')] };
      stub.computers = { acme: ['offline'], beta: ['online', 'online'] };
      const drawn = await recordingHome();
      const change = await prepare();
      // A phone slow to read the next workspace's copy, which leaves the time to show another's.
      const reading = Promise.withResolvers<void>();
      vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
        if (/\/beta\/(agents|runtimes)$/.test(key)) await reading.promise;
        return (await AsyncStorage.multiGet([key]))[0]?.[1] ?? null;
      });
      await drawingEachState(change);
      expect(await bar('Beta')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Agents' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Runtimes' })).toBeOnTheScreen();
      await drawingEachState(() => reading.resolve());
      await settle();

      expect(
        await screen.findByRole('button', { name: 'Agents, 2 agents · 2 working' }),
      ).toBeOnTheScreen();
      expect(
        screen.getByRole('button', { name: 'Runtimes, 2 computers online' }),
      ).toBeOnTheScreen();
      expect(navigation.getRootState()?.routes.map(({ name }) => name)).toEqual(['Home']);
      const onBeta = drawn.filter(({ named }) => named.startsWith('Workspace: Beta'));
      expect(onBeta).not.toHaveLength(0);
      expect(
        onBeta.filter(({ lines }) => lines.includes(onAcmeLine) || lines.includes(onAcmeComputers)),
      ).toEqual([]);
    },
  );
});
