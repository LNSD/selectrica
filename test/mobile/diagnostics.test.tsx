/** @module-tag integration */
import { act, screen, userEvent, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, Platform, StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { json } from '../../src/client/test-transport';
import { writeTo } from '../../src/trace/trace';
import configReply from '../exchanges/fixtures/v0.19.2/OUT-001.json' with { type: 'json' };
import workspacesReply from '../exchanges/fixtures/v0.19.2/OUT-002.json' with { type: 'json' };
import agentsReply from '../exchanges/fixtures/v0.19.2/OUT-035.json' with { type: 'json' };
import { clipboard } from './clipboard.setup';
import { controlledPhone } from './controlled-phone';
import { openFromMenu, press, pullToRefresh } from './helpers';
import { navigation, openUrl } from './render-app';
import { signedIn, testAccount } from './signed-in';

// The record of what the app did, from the Connection screen to one request and the copied text, over the app's own
// services. The clipboard, the system's own notice and what a screen reader speaks are device checks.

// The version of the build, which the test environment has none of.
const build = vi.hoisted(() => ({ version: 'v0.0.1-1-gb22a259-dirty' }));
vi.mock('expo-constants', () => ({ default: { expoConfig: build } }));

const phone = controlledPhone(new Date(2026, 11, 22, 9, 40));
const config = '/api/config';
const agents = '/api/agents';
const secret = 'mul_secret_4f1c';
const replyWords = 'reply_marker_5d3b';

const rows = () => screen.getAllByTestId('timeline-row').map((row) => row.props.accessibilityLabel);
const copyButton = () => screen.getByRole('button', { name: 'Copy diagnostics' });
const back = () => act(() => navigation.goBack());

/** A phone on the Connection screen that signed in with a token and loaded its lists. */
const onConnection = async () => {
  await signedIn({ secret });
  phone.answer('/api/workspaces', () => json(200, workspacesReply.response.body));
  phone.answer(agents, () => json(200, agentsReply.response.body));
  phone.answer(config, () => json(200, configReply.response.body));
  phone.answer('/readyz', () => json(200, { status: 'ok' }));
  phone.answer('/api/me', (request) =>
    request.headers.authorization === `Bearer ${secret}`
      ? json(200, testAccount)
      : json(401, { error: replyWords }),
  );
  await phone.start('/workspace/team');
  await screen.findByRole('button', { name: /^Agents, / });
  await openFromMenu(/^Settings/);
  await press(/^Connection, /);
  await screen.findByTestId('connection-status');
  // The start is over: the check of the screen's opening, during which nothing can be copied, and the lists it loads once
  // more when live updates are accepted, which a check would join.
  await phone.pass('2 seconds');
};

/** The same, once a list has failed three times with the server's own words, sent with the token. */
const withFailure = async () => {
  await onConnection();
  // Until the lists of the start are saved, a refresh joins their load and asks the server for nothing.
  await phone.pass('1 second');
  await phone.network('wifi');
  // The check would share a load of the start that is still running, and that one is answered.
  await phone.pass('2 seconds');
  phone.answer(agents, () => json(503, { error: replyWords }));
  await press('Check connection');
  await phone.pass('5 seconds');
};

const openFailure = async () => {
  await press(/^Diagnostics, /);
  await press(/Load agents, failed/);
};

/** Runs the rest of the test on a phone with this system. */
const on = (os: 'ios' | 'android', version: number | string) => {
  vi.spyOn(Platform, 'OS', 'get').mockReturnValue(os as 'android');
  vi.spyOn(Platform, 'Version', 'get').mockReturnValue(version as number);
};

let announced: ReadonlyArray<string>;
beforeEach(() => {
  const heard: Array<string> = [];
  announced = heard;
  vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(
    (words) => void heard.push(words),
  );
});
afterEach(async () => {
  await phone.reset();
  vi.restoreAllMocks();
});

describe('the copied text', () => {
  test('after requests sent with a token, failed ones too, holds nothing private', async () => {
    //* Given
    await withFailure();

    //* When
    await press('Copy diagnostics');

    //* Then
    const text = clipboard.text ?? '';
    expect(text).toMatch(/Load agents {2}Failed\. The server had a problem\. 3 tries/);
    expect(text).toMatch(/Try 3 .* Status 503 .* Request ID [0-9a-f]{32}\n/);
    expect(text).toContain('Phone network: Wi-Fi');
    expect(text).toContain('Features: 7 of 7 available');
    const [workspace] = workspacesReply.response.body;
    const [agent] = agentsReply.response.body;
    for (const hidden of [
      secret,
      'mul_',
      'Bearer',
      replyWords,
      testAccount.id,
      testAccount.name,
      testAccount.email,
      workspace?.id,
      workspace?.name,
      workspace?.slug,
      agent?.id,
      agent?.name,
      '/api/',
    ]) {
      expect(hidden).toBeTruthy();
      expect(text).not.toContain(hidden);
    }
  });

  test('is the same from the Diagnostics screen', async () => {
    await withFailure();
    await press('Copy diagnostics');
    const fromConnection = clipboard.text;
    await press(/^Diagnostics, /);
    clipboard.text = undefined;

    await press('Copy diagnostics');

    const copied = (text = '') => text.replace(/^Copied: .*$/m, '');
    expect(copied(clipboard.text)).toBe(copied(fromConnection));
  });

  test('cannot be copied while a check runs, on either screen', async () => {
    //* Given
    await onConnection();
    const asked = phone.hold(config);
    await press('Check connection');
    await asked.asked;

    //* Then
    expect(copyButton()).toBeDisabled();
    await press(/^Diagnostics, /);
    await screen.findByText('Features on this server');
    expect(copyButton()).toBeDisabled();
    await asked.release(() => json(200, configReply.response.body));
    await waitFor(() => expect(copyButton()).toBeEnabled());
    // A check that passed loads the lists again.
    await phone.pass('1 second');
  });
});

describe('the notice after copying', () => {
  test.each([
    ['ios', '26.1'],
    ['android', 32],
  ] as const)('is shown and spoken by the app on %s %s', async (os, version) => {
    await onConnection();
    on(os, version);

    await press('Copy diagnostics');

    const notice = 'Diagnostics copied. The server address is included.';
    expect(await screen.findByText(notice)).toBeOnTheScreen();
    expect(announced).toContain(notice);
  });

  test('is left to Android from 13', async () => {
    await onConnection();
    on('android', 33);
    // What the check of the opening said.
    const before = announced.length;

    await press('Copy diagnostics');

    expect(clipboard.text).toContain('Mobile app diagnostics');
    expect(screen.queryByText(/^Diagnostics copied/)).not.toBeOnTheScreen();
    expect(announced.slice(before)).toEqual([]);
  });

  test.each([
    ['refused', 'CopyRefused'],
    ['broken', 'ClipboardUnavailable'],
  ] as const)('says that a %s copy failed, and records only why', async (fails, failure) => {
    //* Given
    await onConnection();
    on('android', 33);
    clipboard.fails = fails;
    const lines: Array<string> = [];
    const previous = writeTo((line) => lines.push(line));
    onTestFinished(() => void writeTo(previous));

    //* When
    await press('Copy diagnostics');

    //* Then
    const words = "Couldn't copy. Try again.";
    expect(await screen.findByText(words)).toBeOnTheScreen();
    expect(announced).toContain(words);
    const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(records.filter(({ message }) => message === 'copy failed')).toEqual([
      {
        type: 'log',
        at: expect.any(String),
        level: 'Error',
        message: 'copy failed',
        outcome: 'failed',
        failure,
        attributes: { operation: 'clipboard.copy' },
      },
    ]);
    // The first line of the text, which the broken clipboard quotes.
    expect(lines.join('\n')).not.toContain('Mobile app diagnostics');
  });
});

describe('the Diagnostics screen', () => {
  test('moves no row while it is read, only when it is pulled down', async () => {
    //* Given
    await onConnection();
    await press(/^Diagnostics, /);
    await screen.findByRole('radio', { name: /^All/ });
    const before = rows();

    //* When
    await phone.network('cellular');
    await phone.app('background');
    await phone.pass('10 minutes');
    await phone.app('active');
    await phone.pass('1 second');

    //* Then
    expect(rows()).toEqual(before);
    await pullToRefresh(screen.getByText('Requests'));
    await waitFor(() => expect(rows().length).toBeGreaterThan(before.length));
    expect(rows()).toContainEqual(
      expect.stringMatching(/App returned from the background, Away for 10 min$/),
    );
    // The app closes its live connection half a minute after it leaves, which ends the quiet before it.
    expect(screen.getByText('9 min with nothing recorded')).toBeOnTheScreen();
  });

  test('is read again each time it opens', async () => {
    await onConnection();
    await press(/^Diagnostics, /);
    await screen.findByRole('radio', { name: /^All/ });
    const before = rows().length;
    await back();
    await phone.network('cellular');
    await phone.pass('1 second');

    await press(/^Diagnostics, /);

    await screen.findByRole('radio', { name: /^All/ });
    expect(rows()).toHaveLength(before + 1);
  });

  test('shows only what failed once asked to, with one choice made at any time', async () => {
    //* Given
    await withFailure();
    await press(/^Diagnostics, /);
    const choice = (name: RegExp) => screen.getByRole('radio', { name });
    await screen.findByRole('radio', { name: 'Failed 1' });
    expect(choice(/^All/)).toBeChecked();
    expect(choice(/^Failed/)).not.toBeChecked();

    //* When
    await userEvent.press(choice(/^Failed/));

    //* Then
    expect(choice(/^Failed/)).toBeChecked();
    expect(choice(/^All/)).not.toBeChecked();
    expect(rows()).toEqual([
      expect.stringMatching(
        /^09:40:\d\d AM, Load agents, failed, the server had a problem, 3 tries, (less than )?\d\.\d seconds$/,
      ),
    ]);
  });

  test('keeps status codes and request IDs to the detail and the copied text', async () => {
    await withFailure();
    expect(screen.queryByText(/503|Request ID/)).not.toBeOnTheScreen();
    await press(/^Diagnostics, /);
    await screen.findByRole('radio', { name: /^All/ });

    expect(screen.queryByText(/503|Request ID/)).not.toBeOnTheScreen();
  });

  test('lists each feature the server has or is too old for, once a check has read them', async () => {
    await signedIn({ secret });
    phone.answer(config, () =>
      json(200, { ...configReply.response.body, issue_blockers_supported: false }),
    );
    phone.answer('/readyz', () => json(200, { status: 'ok' }));
    phone.answer('/api/me', () => json(200, testAccount));
    await phone.start('/connection/diagnostics');
    expect(await screen.findByText(/^Not known yet/)).toBeOnTheScreen();

    await act(async () => openUrl('/connection'));
    await phone.pass('2 seconds');
    await press(/^Diagnostics, /);

    expect(await screen.findByText('6 of 7 available')).toBeOnTheScreen();
    expect(screen.getByLabelText('Issue blockers, Server too old')).toBeOnTheScreen();
    expect(screen.getByLabelText('Local worktrees, Available')).toBeOnTheScreen();
  });

  test('says so while nothing is recorded, and since when', async () => {
    await signedIn({ secret });

    await phone.start('/connection/diagnostics');

    expect(
      await screen.findByText(/^Nothing recorded since the app opened today at 09:40/),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
  });

  test.each([
    ['side by side at the default text size', { width: 390, fontScale: 1 }, 'row'],
    ['one per line on a narrow screen', { width: 320, fontScale: 1 }, undefined],
    ['one per line with the largest text', { width: 390, fontScale: 2 }, undefined],
  ] as const)('sets its numbers %s', async (_, size, direction) => {
    vi.spyOn(Dimensions, 'get').mockReturnValue({ height: 800, scale: 2, ...size });
    await onConnection();
    await press(/^Diagnostics, /);

    const tiles = await screen.findByTestId('stat-tiles');

    expect(StyleSheet.flatten(tiles.props.style).flexDirection).toBe(direction);
  });

  test('opens the entry of the row pressed, also once only failures are listed', async () => {
    //* Given
    await withFailure();
    // Newer than the failure, which is then not the first entry of the record.
    await phone.network('cellular');
    await press(/^Diagnostics, /);
    await userEvent.press(await screen.findByRole('radio', { name: 'Failed 1' }));

    //* When
    await press(/Load agents, failed/);

    //* Then
    expect(await screen.findAllByText('Status 503')).toHaveLength(3);
  });

  test('opens a server check and what the phone told as well', async () => {
    await withFailure();
    await press(/^Diagnostics, /);

    // The check of the opening, and the one asked for.
    const [, asked] = screen.getAllByRole('button', { name: /Server check, passed/ });
    await userEvent.press(asked);
    expect(await screen.findByText(/A check may take 10 s/)).toBeOnTheScreen();
    await back();
    await press(/Network, Wi-Fi/);

    expect(await screen.findByLabelText(/^Wi-Fi, Dec 22, 2026/)).toBeOnTheScreen();
  });

  test('sums up the requests, the failures and the slowest', async () => {
    await withFailure();
    await press(/^Diagnostics, /);
    await screen.findByRole('radio', { name: 'Failed 1' });

    const requests = rows().filter((name) => / (try|tries), /.test(name));
    expect(requests.length).toBeLessThan(rows().length);
    expect(screen.getByLabelText(`Requests, ${requests.length}`)).toBeOnTheScreen();
    expect(screen.getByLabelText('Failed, 1')).toBeOnTheScreen();
    // The clock that measures a duration is not the test's, so how long it took is not fixed.
    expect(screen.getByLabelText(/^Slowest, (less than )?\d+\.\d s$/)).toBeOnTheScreen();
  });

  test('agrees with its card on Connection, and both draw a failure taller', async () => {
    //* Given
    await withFailure();
    const heights = (outcome: string) =>
      screen
        .getAllByTestId(`block ${outcome}`, { includeHiddenElements: true })
        .map(({ props }) => Number(StyleSheet.flatten(props.style).height));
    const card = screen.getByRole('button', { name: /^Diagnostics, / }).props.accessibilityLabel;
    expect(heights('failed')).toHaveLength(1);

    //* When
    await press(/^Diagnostics, /);
    await screen.findByRole('radio', { name: 'Failed 1' });

    //* Then
    expect(card).toBe(`Diagnostics, ${rows().length} events, 1 failed`);
    // The card's, on the screen under this one, and the view's.
    expect(heights('failed')).toHaveLength(2);
    expect(Math.min(...heights('failed'))).toBeGreaterThan(Math.max(...heights('answered')));
  });

  test('runs its strip from the oldest time to the newest', async () => {
    await onConnection();
    await phone.pass('3 minutes');
    await press('Check connection');
    await phone.pass('1 second');

    await press(/^Diagnostics, /);

    await screen.findByRole('radio', { name: /^All/ });
    const times = screen.getAllByText(/^09:4\d AM$/, { includeHiddenElements: true });
    expect(times.map(({ props }) => props.children)).toEqual(['09:40 AM', '09:43 AM']);
  });

  test('fills no bar for requests that took almost no time', async () => {
    await withFailure();
    await press(/^Diagnostics, /);
    await screen.findByRole('radio', { name: 'Failed 1' });

    const filled = screen
      .getAllByTestId('duration-bar', { includeHiddenElements: true })
      .map(({ children: [fill] }) => {
        if (fill === undefined || typeof fill === 'string') throw new Error('The bar has no fill.');
        return Number.parseFloat(String(StyleSheet.flatten(fill.props.style).width));
      });
    expect(Math.max(...filled)).toBeLessThan(5);
  });

  test('says the day of what did not happen today', async () => {
    await withFailure();
    vi.setSystemTime(new Date(2026, 11, 23, 9, 41));
    await phone.pass('1 minute');

    await press(/^Diagnostics, /);

    await screen.findByRole('radio', { name: /^All/ });
    const failures = rows().filter((name) => name.includes('Load agents, failed'));
    expect(failures.at(-1)).toMatch(/^yesterday, 09:40:/);
  });

  test('names the build and the release of Android, as the copied text does', async () => {
    await onConnection();
    vi.spyOn(Platform, 'constants', 'get').mockReturnValue({ Release: '12' } as never);
    on('android', 31);

    await press(/^Diagnostics, /);
    await press('Copy diagnostics');

    expect(screen.getByText(`App ${build.version} on Android 12`)).toBeOnTheScreen();
    expect(clipboard.text).toContain(`\nApp: ${build.version} on Android 12\n`);
  });

  test('has no connection bar, nor has a request in it, while the server has a problem', async () => {
    //* Given
    await withFailure();
    const bar = () => screen.queryByTestId('connection-bar');

    //* When
    await press(/^Diagnostics, /);
    await screen.findByRole('radio', { name: 'Failed 1' });

    //* Then
    expect(bar()).not.toBeOnTheScreen();
    await press(/Load agents, failed/);
    await screen.findAllByText('Status 503');
    expect(bar()).not.toBeOnTheScreen();
    for (const _ of ['Diagnostics', 'Connection', 'Settings']) await back();
    expect(navigation.getCurrentRoute()?.name).toBe('Settings');
    expect(bar()).toBeOnTheScreen();
  });

  test('opened by a link with no server saved hands over to Welcome', async () => {
    await phone.start('/connection/diagnostics/0');

    expect(await screen.findByText('Connect to Multica')).toBeOnTheScreen();
  });
});

describe('a failed request', () => {
  test('shows each try with its status, the phone then, and copies one ID', async () => {
    //* Given
    await withFailure();

    //* When
    await openFailure();

    //* Then
    expect(await screen.findByText('Failed. The server had a problem')).toBeOnTheScreen();
    expect(screen.getAllByText('Status 503')).toHaveLength(3);
    expect(screen.getByText(/against the 9 s limit/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Phone network, Wi-Fi')).toBeOnTheScreen();
    expect(screen.getByLabelText('App, Foreground, In use at the time')).toBeOnTheScreen();
    await press('Copy the request ID of try 2');
    const ids = screen.getAllByText(/^[0-9a-f]{32}$/).map(({ props }) => props.children);
    expect(new Set(ids).size).toBe(3);
    expect(clipboard.text).toBe(ids[1]);
  });

  test('stays as it was opened while the app goes on', async () => {
    await withFailure();
    await openFailure();
    await screen.findAllByText('Status 503');

    await phone.app('background');
    await phone.pass('10 minutes');
    await phone.app('active');
    await phone.pass('1 second');

    expect(screen.getAllByText('Status 503')).toHaveLength(3);
  });

  test('says in words that no answer came', async () => {
    await onConnection();
    await phone.disconnect();
    await press('Check connection');
    await phone.pass('5 seconds');
    await press(/^Diagnostics, /);
    await press(/Look for the server, failed/);

    expect((await screen.findAllByText('No answer')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Status \d/)).not.toBeOnTheScreen();
  });
});
