/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import * as safeArea from 'react-native-safe-area-context';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { parameters } from '../../src/client/parameters';
import { json } from '../../src/client/test-transport';
import { offlineDelay } from '../../src/services/connection-status';
import configReply from '../exchanges/fixtures/v0.17.0/OUT-001.json' with { type: 'json' };
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import agentsReply from '../exchanges/fixtures/v0.17.0/OUT-035.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { press, pullToRefresh, signOut } from './helpers';
import { navigation } from './render-app';
import { secureStore } from './secure-store.setup';
import { signedIn, testAccount } from './signed-in';

// The Connection screen over the app's own services: what it says, what its check changes and what the
// lists underneath then show. The renderer lays nothing out, so what fits on the first screen is a device check.

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
const workspaces = '/api/workspaces';
const agents = '/api/agents';
const config = '/api/config';
const me = '/api/me';
const [agent] = agentsReply.response.body;
/** Home's way to the agents, once it has their state to tell. */
const agentsButton = { name: /^Agents, / };

const repeatsPass = () => phone.pass('5 seconds');
const sentTo = (path: string) => phone.sent().filter((sent) => sent === path).length;
const status = () => screen.getByTestId('connection-status').props.accessibilityLabel;
/** Waits for the card to say so, as a check ends on its own time. */
const says = (words: RegExp) => waitFor(() => expect(status()).toMatch(words));
const announced = () => vi.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.flat();
/** The words under a step's name. */
const step = (name: string) => {
  for (const n of [1, 2, 3, 4]) {
    const words = within(screen.getByTestId(`step ${n}`)).getAllByText(/./);
    const [first, second] = words.map(({ props }) => props.children);
    if (first === name) return second;
  }
  return undefined;
};

/** Waits for a step to say so. */
const stepSays = (name: string, words: string) => waitFor(() => expect(step(name)).toBe(words));

/** A signed-in phone on Home with its agents loaded, and a server that passes every check. */
const showingHome = async (url?: string) => {
  await signedIn({ url });
  phone.answer(workspaces, () => json(200, workspacesReply.response.body));
  phone.answer(agents, () => json(200, agentsReply.response.body));
  phone.answer(config, () => json(200, configReply.response.body));
  phone.answer('/readyz', () => json(200, { status: 'ok' }));
  phone.answer(me, () => json(200, testAccount));
  await phone.start();
  await screen.findByRole('button', agentsButton);
};
const openedFromAccount = async () => {
  await press('Account');
  await press(/^Server, /);
  await screen.findByTestId('connection-status');
};
/** The server away and a load that found it so, then the screen. */
const openedUnreachable = async () => {
  await showingHome();
  await phone.disconnect();
  await press(/^Workspace: /);
  await repeatsPass();
  await press('Close');
  await openedFromAccount();
};
const back = () => act(() => navigation.goBack());

beforeEach(() => {
  vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(async () => {
  await phone.reset();
  vi.restoreAllMocks();
});

describe('the Connection screen with the server out of reach', () => {
  test('tells the verdict, the cause and the next step', async () => {
    await openedUnreachable();

    expect(status()).toBe('multica.test, server unreachable, last reached today at 09:00 AM');
    // On the card, and on the tile of the last failure.
    expect(screen.getAllByText('The server cannot be reached.')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Check again' })).toBeOnTheScreen();
  });

  test('turns "Connected" on a check that passes, and brings the lists underneath up to date', async () => {
    //* Given
    await openedUnreachable();
    phone.reconnect();
    phone.answer(agents, () => json(200, [{ ...agent, name: 'Renamed' }]));

    //* When
    await press('Check again');

    //* Then
    await says(/^multica\.test, connected, last reached today/);
    expect(step('Sign-in')).toBe(`Accepted. ${testAccount.name}`);
    await back();
    await back();
    await press(agentsButton.name);
    expect(await screen.findByTestId('agent Renamed')).toBeOnTheScreen();
  });

  test('says what a failed check found, speaks once at its end and leaves the lists alone', async () => {
    //* Given
    await openedUnreachable();
    // The app's own reload after its live connection failed to come back is over by then.
    await repeatsPass();
    const loads = [sentTo(workspaces), sentTo(agents)];
    const before = announced().length;

    //* When
    await press('Check again');

    //* Then
    expect(await screen.findByText("Couldn't reach the server")).toBeOnTheScreen();
    expect(step('Reachability')).toBe('Failed. No answer from the server');
    expect(step('Connection security')).toBe('Not run');
    expect(step('Sign-in')).toBe('Not run. Still signed in on this phone');
    expect(sentTo(me)).toBe(0);
    expect(announced().slice(before)).toEqual([status()]);
    expect([sentTo(workspaces), sentTo(agents)]).toEqual(loads);
  });
});

describe('a check that runs', () => {
  test('changes nothing of the lists or the card, and is the only one, until it ends', async () => {
    //* Given
    await showingHome();
    await openedFromAccount();
    const asked = phone.hold(config);
    const loads = sentTo(agents);

    //* When
    await press('Check connection');
    await asked.asked;
    await press('Check connection');
    await pullToRefresh(screen.getByText('Checks'));

    //* Then
    expect(sentTo(config)).toBe(1);
    expect(status()).toMatch(/^multica\.test, connected, last reached today at 09:00/);
    expect(step('Reachability')).toBe('Running');
    expect(step('Sign-in')).toBe('Waiting');
    expect(sentTo(agents)).toBe(loads);
    await asked.release(() => json(200, configReply.response.body));
    await stepSays('Sign-in', `Accepted. ${testAccount.name}`);
    expect(sentTo(config)).toBe(1);
    await waitFor(() => expect(sentTo(agents)).toBe(loads + 1));
  });

  test('starts from pulling the screen down too', async () => {
    await showingHome();
    await openedFromAccount();

    await pullToRefresh(screen.getByText('Checks'));

    await stepSays('Sign-in', `Accepted. ${testAccount.name}`);
    expect(sentTo(config)).toBe(1);
  });

  test('is stopped by leaving the screen, which keeps the earlier result and loads nothing', async () => {
    //* Given
    await showingHome();
    await openedFromAccount();
    await press('Check connection');
    await stepSays('Sign-in', `Accepted. ${testAccount.name}`);
    await phone.pass('1 second');
    // The lists the check brought up to date are saved before it ends.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Check connection' })).not.toBeBusy(),
    );
    const loads = [sentTo(workspaces), sentTo(agents)];
    const asked = phone.hold(config);
    await press('Check connection');
    await asked.asked;
    expect(phone.waiting()).toBe(1);

    //* When
    await back();
    await phone.pass('1 second');

    //* Then
    expect(phone.waiting()).toBe(0);
    expect([sentTo(workspaces), sentTo(agents)]).toEqual(loads);
    await press(/^Server, /);
    await stepSays('Multica identity', 'Passed. Multica v0.17.0');
    expect(status()).toMatch(/connected/);
    expect(screen.getByRole('button', { name: 'Check connection' })).toBeOnTheScreen();
  });

  test('ends within the limit when the server never says whether it is ready', async () => {
    //* Given
    await showingHome();
    await openedFromAccount();
    phone.hold('/readyz');

    //* When
    await press('Check connection');
    await phone.pass('10 seconds');

    //* Then
    await stepSays('Sign-in', `Accepted. ${testAccount.name}`);
  });
});

describe('the sign-in step', () => {
  test('tells a refused sign-in as ended, and only then signs the person out', async () => {
    //* Given
    await showingHome();
    await openedFromAccount();
    phone.answer(me, () => json(401, { error: 'invalid token' }));

    //* When
    await press('Check connection');
    await screen.findByRole('heading', { name: 'Sign in again' });
    await back();

    //* Then
    await says(/^multica\.test, signed out, last reached/);
    expect(step('Multica identity')).toBe('Passed. Multica v0.17.0');
    expect(step('Sign-in')).toBe('Ended. The server refused it');
    expect(screen.getByText('Last signed in as')).toBeOnTheScreen();
    expect(screen.queryByText(`as ${testAccount.name}`)).not.toBeOnTheScreen();
    expect(screen.queryByText('With a personal access token')).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /check/i })).not.toBeOnTheScreen();
    await press('Sign in again');
    expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeOnTheScreen();
  });

  test.each([
    ['a server error', 500, 'The server had a problem.'],
    ['a limit on requests', 429, 'The server refused: too many requests.'],
  ])('on %s neither accepts nor ends the sign-in', async (_, code, what) => {
    //* Given
    await showingHome();
    await openedFromAccount();
    phone.answer(me, () => json(code, { error: 'server wording' }));

    //* When
    await press('Check connection');
    await repeatsPass();

    //* Then
    await says(/server problem/);
    expect(step('Sign-in')).toBe(`Failed. ${what} Still signed in on this phone`);
    expect(screen.getByText('Signed in as')).toBeOnTheScreen();
    expect(screen.queryByText(/\b(500|429)\b|server wording|mul_/)).not.toBeOnTheScreen();
  });

  test('that the phone cannot read sends nothing and is no sign-out', async () => {
    //* Given
    await showingHome();
    await phone.stop();
    const read = vi.spyOn(secureStore, 'get').mockImplementation(() => {
      throw new Error('locked');
    });
    await phone.start();
    await screen.findByRole('button', agentsButton);
    await openedFromAccount();

    //* When
    await press('Check again');

    //* Then
    await stepSays('Multica identity', 'Passed. Multica v0.17.0');
    expect(sentTo(me)).toBe(0);
    expect(status()).toMatch(/^multica\.test, sign-in not checked/);
    expect(step('Sign-in')).toMatch(/^Not run\. .*still signed in$/);
    expect(screen.getByText('Signed in as')).toBeOnTheScreen();
    read.mockRestore();
    await press('Check again');
    await says(/^multica\.test, connected/);
  });
});

describe('signing out from the Connection screen', () => {
  const expectWelcome = async () => {
    expect(await screen.findByRole('button', { name: /^Multica Cloud/ })).toBeEnabled();
    expect(navigation.getRootState()?.routes.map(({ name }) => name)).toEqual(['Home']);
    expect(secureStore.has('secret.e0.s0')).toBe(false);
  };

  test('is offered on a problem, also while it is checked again, and ends on Welcome offline', async () => {
    //* Given
    await openedUnreachable();
    await press('Check again');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeOnTheScreen();

    //* When
    await signOut();
    await phone.pass(parameters.waitLimit);

    //* Then
    await expectWelcome();
    expect(
      screen.getByText(/^https:\/\/multica\.test could not confirm it was withdrawn/),
    ).toBeOnTheScreen();
  });

  test('is offered once the sign-in has ended, with nothing left to withdraw', async () => {
    //* Given
    await showingHome();
    await openedFromAccount();
    phone.answer(me, () => json(401, { error: 'invalid token' }));
    await press('Check connection');
    await screen.findByRole('heading', { name: 'Sign in again' });
    await back();
    await says(/signed out/);

    //* When
    await signOut();

    //* Then
    await expectWelcome();
    expect(await screen.findByText('You are signed out.')).toBeOnTheScreen();
    expect(sentTo('/api/tokens')).toBe(0);
  });

  test('leaves only Welcome to go back to over an account opened by its link, with no Home under it', async () => {
    //* Given
    await signedIn();
    await phone.disconnect();
    await phone.start('/account');
    await press(/^Server, /);
    await phone.pass('10 seconds');
    await says(/server unreachable/);

    //* When
    await signOut();
    await phone.pass(parameters.waitLimit);

    //* Then
    await expectWelcome();
    expect(navigation.canGoBack()).toBe(false);
  });

  test('is not offered while the server is connected', async () => {
    await showingHome();

    await openedFromAccount();

    expect(status()).toMatch(/connected/);
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeOnTheScreen();
  });

  test('starts once when tapped twice, and does not ask again while it starts', async () => {
    //* Given
    await openedUnreachable();
    const held = Promise.withResolvers<void>();
    const write = vi.mocked(AsyncStorage.setItem).getMockImplementation();
    const starts = vi.fn();
    vi.spyOn(AsyncStorage, 'setItem').mockImplementation(async (key, value) => {
      if (key.endsWith('/sign-out')) {
        starts();
        await held.promise;
      }
      return write?.(key, value);
    });
    await press('Sign out');
    const [onCard, inPrompt] = await screen.findAllByRole('button', { name: 'Sign out' });

    //* When
    await fireEvent.press(inPrompt);
    await fireEvent.press(inPrompt);
    await fireEvent.press(onCard);

    //* Then
    expect(screen.queryByRole('heading', { name: 'Sign out?' })).not.toBeOnTheScreen();
    await act(async () => held.resolve());
    await phone.pass(parameters.waitLimit);
    await expectWelcome();
    expect(starts).toHaveBeenCalledTimes(1);
  });

  test('says there when the phone cannot start it, and stays signed in', async () => {
    //* Given
    await openedUnreachable();
    const write = vi.mocked(AsyncStorage.setItem).getMockImplementation();
    vi.spyOn(AsyncStorage, 'setItem').mockImplementation(async (key, value) => {
      if (key.endsWith('/sign-out')) throw new Error('disk full');
      return write?.(key, value);
    });

    //* When
    await signOut();

    //* Then
    expect(
      await screen.findByText('This phone could not start signing out. Nothing changed.'),
    ).toBeOnTheScreen();
    expect(secureStore.has('secret.e0.s0')).toBe(true);
  });
});

describe('the phone with no network', () => {
  test('is told so on the card and the first step, with no word of the server or a VPN', async () => {
    //* Given
    await showingHome();
    await openedFromAccount();

    //* When
    await phone.disconnect();
    await phone.network('none');
    await phone.pass(offlineDelay);

    //* Then
    await says(/^multica\.test, phone offline/);
    expect(step('Reachability')).toBe('Failed. This phone has no network');
    expect(step('Sign-in')).toBe('Not run. Still signed in on this phone');
    expect(screen.queryByText(/VPN|tailnet/)).not.toBeOnTheScreen();
  });
});

describe('the Connection screen', () => {
  test('turns "Connected" without a tap once the server is reached another way', async () => {
    //* Given
    await openedUnreachable();

    //* When
    phone.reconnect();
    await phone.pass('2 minutes');

    //* Then
    await says(/^multica\.test, connected/);
  });

  test('says that plain HTTP is not encrypted when a later step fails', async () => {
    await showingHome('http://192.168.1.4:8080');
    phone.answer(config, () => json(500, {}));
    await openedFromAccount();

    await press('Check connection');

    await stepSays('Multica identity', "Failed. This isn't a Multica server");
    expect(step('Connection security')).toBe('Not encrypted');
  });

  test('keeps its buttons clear of a system bar at the side', async () => {
    const insets = { top: 0, right: 48, bottom: 0, left: 24 };
    vi.spyOn(safeArea, 'useSafeAreaInsets').mockReturnValue(insets);
    await showingHome();
    await openedFromAccount();

    const clear = { left: 0, right: 0 };
    for (
      let around = screen.getByTestId('connection-status').parent;
      around;
      around = around.parent
    ) {
      const { paddingLeft = 0, paddingRight = 0 } = StyleSheet.flatten(around.props.style) ?? {};
      clear.left += paddingLeft;
      clear.right += paddingRight;
    }
    expect(clear.right).toBeGreaterThan(insets.right);
    expect(clear.left).toBeGreaterThan(insets.left);
  });

  test('shows who is signed in, the facts and the whole address', async () => {
    await showingHome();
    await openedFromAccount();

    expect(screen.getByText(testAccount.email)).toBeOnTheScreen();
    expect(screen.getByText('With a personal access token')).toBeOnTheScreen();
    expect(screen.getByLabelText('Security, Encrypted, HTTPS')).toBeOnTheScreen();
    expect(screen.getByLabelText('Server version, Not known yet')).toBeOnTheScreen();
    expect(screen.getByLabelText('Last failure, None, Since the app opened')).toBeOnTheScreen();
    expect(screen.getByText('https://multica.test')).toBeOnTheScreen();
    await press('Check connection');
    expect(
      await screen.findByLabelText(/^Server version, v0\.17\.0, Reported today at/),
    ).toBeOnTheScreen();
  });

  test('says when the server was last reached from the newest saved list after a start with no connection', async () => {
    //* Given
    await showingHome();
    // The switcher loads the workspaces alone, so they are the newer list.
    const loads = sentTo(workspaces);
    vi.setSystemTime(new Date(2026, 11, 21, 9, 30));
    await press(/^Workspace: /);
    await waitFor(() => expect(sentTo(workspaces)).toBe(loads + 1));
    await press('Close');
    await phone.disconnect();
    await phone.stop();
    vi.setSystemTime(new Date(2026, 11, 22, 10, 0));

    //* When
    await phone.start();
    await screen.findByRole('button', agentsButton);
    await openedFromAccount();

    //* Then
    expect(status()).toMatch(/last reached yesterday at 09:30/);
  });

  test('opened by a link with no server saved hands over to Welcome', async () => {
    await phone.start('/connection');

    expect(await screen.findByText('Connect to Multica')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Setup');
  });
});
