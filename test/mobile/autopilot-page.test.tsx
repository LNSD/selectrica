/** @module-tag integration */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, within } from '@testing-library/react-native';
import { UrlParams } from 'effect/http';
import { Linking } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { inBar, press, pullToRefresh, signOut } from './helpers';
import { navigation } from './render-app';
import { signedIn } from './signed-in';

// The page of one autopilot and the screen of all its runs, over the app's own services. What the phone's browser does
// with an address, and what fits a screen, are device checks.

const phone = controlledPhone(new Date(2026, 11, 24, 10, 42));
const dec = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();
const page = '/api/autopilots/audit';
const runsPath = `${page}/runs`;

const audit = {
  id: 'audit',
  title: 'Dependency audit',
  description: 'the prompt',
  status: 'active',
  pause_reason: null,
  assignee_type: 'agent',
  assignee_id: 'builder',
  last_run_at: dec(24, 7),
  last_run_status: 'failed',
  next_run_at: dec(25, 7),
  trigger_kinds: ['schedule'],
  execution_mode: 'create_issue',
  project_id: 'p1',
  created_by_type: 'member',
  created_by_id: 'ada',
  created_at: new Date(2026, 10, 3).toISOString(),
};
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const schedule = {
  id: 't1',
  kind: 'schedule',
  enabled: true,
  cron_expression: '0 7 * * *',
  timezone: zone,
  next_run_at: dec(25, 7),
  last_fired_at: dec(24, 7),
};
const secrets = {
  webhook_token: 'awt_SECRET',
  webhook_path: '/hooks/awt_SECRET',
  webhook_url: 'https://multica.test/hooks/awt_SECRET',
  signing_secret_hint: 'hint-SECRET',
  event_filters: [{ event: 'filter-SECRET' }],
};
const webhook = {
  ...schedule,
  ...secrets,
  id: 't2',
  kind: 'webhook',
  enabled: false,
  cron_expression: null,
  timezone: null,
  next_run_at: null,
  last_fired_at: dec(14, 16, 20),
};
const run = (id: string, over: object = {}) => ({
  id,
  autopilot_id: 'audit',
  source: 'schedule',
  status: 'completed',
  issue_id: null,
  triggered_at: dec(24, 7),
  failure_reason: null,
  ...over,
});
const failedRun = run('r1', {
  status: 'failed',
  reason_code: 'runtime_offline',
  failure_reason: 'runtime offline at dispatch',
});

const answerList = (over: object = {}) =>
  phone.answer('/api/autopilots', () =>
    json(200, { autopilots: [{ ...audit, ...over }], total: 1 }),
  );
const answerPage = (
  triggers: ReadonlyArray<object> = [schedule, webhook],
  description = 'Check.',
) =>
  phone.answer(page, () =>
    json(200, { autopilot: { ...audit, description }, triggers, collaborators: [] }),
  );
/** The server's runs, read by its own `limit` and `offset`. */
const answerRuns = (...all: ReadonlyArray<object>) =>
  phone.answer(runsPath, ({ urlParams }) => {
    const sent = new URLSearchParams(UrlParams.toString(urlParams));
    const offset = Number(sent.get('offset'));
    return json(200, {
      runs: all.slice(offset, offset + Number(sent.get('limit'))),
      total: all.length,
    });
  });
const answerWebApp = (address?: string) =>
  phone.answer('/api/config', () =>
    json(200, address === undefined ? {} : { daemon_app_url: address }),
  );
const answerIssue = (id: string, identifier: string, title: string) =>
  phone.answer(`/api/issues/${id}`, () => json(200, { id, identifier, title }));

const requests = (path: string) => phone.sent().filter((sent) => sent === path).length;
const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
/** With every time as on a 24-hour clock and a day before its month, whatever the locale of the test. */
const plain = (text: string) =>
  text
    .replace(/(\d\d):(\d\d)\s?(AM|PM)/g, (_, hour, minute, half) => {
      const inDay = (Number(hour) % 12) + (half === 'PM' ? 12 : 0);
      return `${String(inDay).padStart(2, '0')}:${minute}`;
    })
    .replace(/\b(Jan|Nov|Dec) (\d+)/g, '$2 $1');
const texts = () =>
  screen
    .getAllByText(/./)
    .map(({ children }) => plain(children.filter((child) => typeof child === 'string').join('')));
/** What the panel at the top says under a label. */
const answered = (label: string) =>
  within(screen.getByTestId(`answer ${label}`))
    .getAllByText(/./)
    .map(({ children }) => plain(children.join('')))
    .slice(1);
const named = (role: 'button' | 'link') =>
  screen.queryAllByRole(role).map(({ props }) => plain(props.accessibilityLabel));

const openPage = async () => {
  await phone.start('/workspace/autopilots/audit');
  await phone.pass('2 seconds');
};
const openAllRuns = async (name: string) => {
  await press(name);
  await phone.pass('1 second');
};
/** The server answers something else, so the connection bar no longer tells of a server problem. */
const othersAnswer = async () => {
  await phone.pass('10 seconds');
  await phone.event('agent:status');
  await phone.pass('5 seconds');
  expect(screen.queryByText('Server problem')).not.toBeOnTheScreen();
};
const back = () => act(async () => navigation.goBack());

beforeEach(async () => {
  await signedIn();
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () =>
    json(200, [
      { id: 'builder', workspace_id: 'a', name: 'Builder', status: 'idle', runtime_bound: true },
    ]),
  );
  phone.answer('/api/squads', () => json(200, [{ id: 'triage', name: 'Triage squad' }]));
  phone.answer('/api/workspaces/a/members', () =>
    json(200, [{ id: 'm1', user_id: 'ada', name: 'Ada Moreno', role: 'member' }]),
  );
  phone.answer('/api/projects/p1', () => json(200, { id: 'p1', title: 'selectrica' }));
  answerWebApp('https://multica.test');
  answerList();
  answerPage();
  answerRuns(failedRun);
  vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await phone.reset();
});

describe('one whose last run failed', () => {
  test('opens from its row, says why and what is next, and goes back to the list', async () => {
    await phone.start();
    await phone.pass('1 second');
    await press(/^Auto/);
    await press(/^Dependency audit\. Failed/);
    await phone.pass('2 seconds');

    expect(texts()).toContain('Every day at 07:00, makes an issue for Builder.');
    expect(answered('Last run')).toEqual([
      'Failed today at 07:00',
      'Started by its schedule',
      'Builder’s runtime was offline.',
      'Open Builder',
    ]);
    expect(named('button').filter((name) => name === 'All runs')).toHaveLength(1);
    // Its one run is told of once, and nothing more is said of it below.
    expect(texts().filter((text) => /^Failed|runtime was offline/.test(text))).toEqual([
      'Failed today at 07:00',
      'Builder’s runtime was offline.',
    ]);
    expect(texts().join()).not.toMatch(/Recent runs|Updated |Saved /);
    expect(answered('Next run')).toEqual(['Tomorrow at 07:00']);
    expect(screen.queryByTestId('answer State')).not.toBeOnTheScreen();

    await press('Open Builder');
    expect(routes()).toContain('Agent');
    await back();
    await back();
    expect(routes()).toEqual(['Home', 'Autopilots']);
  });

  test('shows its triggers and properties, and none of what a webhook is called with', async () => {
    await openPage();
    const said = texts();
    expect(said.slice(said.indexOf('Triggers · 2'))).toEqual(
      expect.arrayContaining([
        'Schedule · on',
        'Every day at 07:00',
        'Webhook · off',
        'Last called 14 Dec, 16:20',
        'Runs as',
        'Builder',
        'Makes an issue',
        'selectrica',
        'Ada Moreno, 3 Nov, 2026',
      ]),
    );
    expect([...said, ...named('button'), ...named('link')].join()).not.toContain('SECRET');
    const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(stored)).toContain('0 7 * * *');
    expect(JSON.stringify(stored)).not.toMatch(/SECRET|Check\.|runtime offline at dispatch/);
  });

  test('gives the server’s words for a reason it does not know', async () => {
    answerRuns({ ...failedRun, reason_code: 'moon_phase', failure_reason: 'timed out after 30m' });
    await openPage();
    expect(answered('Last run')).toContain('The server says: timed out after 30m');
  });

  test('keeps the rest when only its runs fail, which alone are tried again', async () => {
    phone.answer(runsPath, () => json(503, {}));
    await openPage();
    await othersAnswer();
    expect(answered('Last run')).toEqual([
      'Failed today at 07:00',
      'Why is with its runs, which did not load.',
      'Open Builder',
    ]);
    expect(answered('Next run')).toEqual(['Tomorrow at 07:00']);
    expect(texts()).toEqual(
      expect.arrayContaining(['Check.', 'Triggers · 2', 'Runs did not load']),
    );
    expect(named('button').filter((name) => name === 'Try again')).toHaveLength(1);

    const before = requests(page);
    answerRuns(failedRun);
    await press('Try again');
    await phone.pass('2 seconds');
    expect(answered('Last run')).toContain('Builder’s runtime was offline.');
    expect(requests(page)).toBe(before);
    expect(screen.queryByText('Runs did not load')).not.toBeOnTheScreen();
  });

  test('keeps its runs when only the prompt and triggers fail, told once', async () => {
    phone.answer(page, () => json(503, {}));
    await openPage();
    await othersAnswer();
    expect(answered('Last run')).toContain('Builder’s runtime was offline.');
    expect(texts()).toEqual(
      expect.arrayContaining([
        'Prompt did not load',
        'They did not load, as the prompt did not.',
        'All runs',
      ]),
    );
    expect(named('button').filter((name) => name === 'Try again')).toHaveLength(1);
  });

  test('keeps what loaded when a refresh fails, and offers to try each part again', async () => {
    await openPage();
    expect(named('button')).not.toContain('Try again');
    for (const path of [page, runsPath]) phone.answer(path, () => json(503, {}));
    await phone.event('autopilot:run_done', { autopilot_id: 'audit', run_id: 'x' });
    await phone.pass('5 seconds');
    await othersAnswer();
    expect(answered('Last run')).toContain('Builder’s runtime was offline.');
    expect(texts()).toContain('Check.');
    expect(named('button').filter((name) => name === 'Try again')).toHaveLength(2);
  });

  // It starts the app twice, which a busy host does not do within the usual limit.
  test('offline after a restart, shows what is saved with its date and says what is not', {
    timeout: 20_000,
  }, async () => {
    answerList({ next_run_at: dec(24, 10, 30) });
    await openPage();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/autopilots/audit' });
    await phone.pass('10 seconds');
    const said = texts();
    expect(said).toEqual(
      expect.arrayContaining([
        'Dependency audit',
        'Saved 10:42',
        'Every day at 07:00',
        'Not saved on this phone. It shows here when you are back online.',
        'Not saved on this phone. They show here when you are back online.',
      ]),
    );
    expect(answered('Last run')).toEqual([
      'Failed today at 07:00',
      'Why is with its runs, which are not saved on this phone.',
      'Open Builder',
    ]);
    expect(said).not.toContain('Check.');
    expect(inBar('Server unreachable')).toBeOnTheScreen();
    expect(answered('Next run')).toEqual([
      'Was today at 10:30',
      'What happened since is not on this phone.',
    ]);
  });
});

test('leaves nothing of the autopilots on the phone after signing out', async () => {
  await openPage();
  const stored = async () =>
    JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()));
  expect(await stored()).toMatch(/autopilot-triggers/);
  await act(async () => navigation.navigate('Account'));
  await signOut();
  await phone.pass('5 seconds');
  expect(await stored()).not.toMatch(/autopilot|Dependency audit|squads|0 7 \* \* \*/);
});

describe('what a run came to', () => {
  const made = run('r1', { issue_id: 'i1' });
  const openMade = async () => {
    answerList({ last_run_status: 'completed' });
    answerRuns(made);
    await openPage();
  };

  test('is its issue by key and title, which opens in the browser', async () => {
    answerIssue('i1', 'ACME-41', 'Triage: 6 new issues');
    await openMade();
    expect(answered('Last run')).toEqual([
      'Made an issue today at 07:00',
      'Started by its schedule',
      'ACME-41 Triage: 6 new issues',
      'Open ACME-41',
    ]);
    await act(async () => screen.getByRole('link', { name: 'Open ACME-41' }).props.onClick());
    expect(Linking.openURL).toHaveBeenCalledExactlyOnceWith(
      'https://multica.test/acme/issues/ACME-41',
    );
    expect(named('link')).toEqual(['Open ACME-41']);
    // The issue is asked for once, and not again when the connection is back.
    const before = requests(runsPath);
    await phone.disconnect();
    await phone.pass('5 seconds');
    phone.reconnect();
    await phone.pass('1 minute');
    expect(requests(runsPath)).toBeGreaterThan(before);
    expect(requests('/api/issues/i1')).toBe(1);
  });

  test.each([
    ['none', undefined],
    ['one that is not of the web', 'intent://multica.test'],
  ])('has no way on when the server names %s', async (_, address) => {
    answerWebApp(address);
    answerIssue('i1', 'ACME-41', 'Triage: 6 new issues');
    await openMade();
    expect(answered('Last run')).toContain('ACME-41 Triage: 6 new issues');
    expect(named('link')).toEqual([]);
  });

  test('says so of an issue the account cannot read', async () => {
    phone.answer('/api/issues/i1', () => json(404, {}));
    await openMade();
    expect(answered('Last run')).toEqual([
      'Made an issue today at 07:00',
      'Started by its schedule',
      'An issue this account cannot read',
    ]);
    expect(named('link')).toEqual([]);
  });

  test('without an issue opens the page of the agent that ran, and nothing for a squad', async () => {
    answerList({ last_run_status: 'completed' });
    answerRuns(run('r1'));
    await openPage();
    expect(answered('Last run').at(-1)).toBe('Open what Builder did');
    await press('Open what Builder did');
    expect(navigation.getCurrentRoute()).toMatchObject({
      name: 'Agent',
      params: { agent: 'builder' },
    });
    await back();

    answerList({
      last_run_status: 'completed',
      assignee_type: 'squad',
      assignee_id: 'triage',
    });
    await phone.event('autopilot:updated');
    await phone.pass('2 seconds');
    expect(answered('Last run')).toEqual(['Finished today at 07:00', 'Started by its schedule']);
  });

  test('is still running, and not told as finished', async () => {
    answerList({ last_run_status: 'running' });
    answerRuns(run('r1', { status: 'running' }));
    await openPage();
    expect(answered('This run')[0]).toBe('Running since 07:00');
  });

  test('is told as not known for a state and a start this app does not know', async () => {
    answerList({ last_run_status: 'pondering' });
    answerRuns(run('r1', { status: 'pondering', source: 'dream' }));
    await openPage();
    expect(answered('Last run')).toEqual([
      'Last run today at 07:00',
      'Started another way',
      'It ended in a state this version of the app does not know.',
    ]);
    await openAllRuns('All runs');
    expect(texts()).toEqual(
      expect.arrayContaining([
        'Today, 07:00 · started another way',
        'Ended in a state this app does not know',
      ]),
    );
    // One load gave them all, so nothing says where the list ends.
    expect(screen.queryByText(/^That is all/)).not.toBeOnTheScreen();
  });

  test('skipped leads to Runtimes, and Back from a computer there goes the same way', async () => {
    phone.answer('/api/runtimes', () =>
      json(200, [
        {
          id: 'claude',
          workspace_id: 'a',
          daemon_id: 'alpha',
          name: 'Claude (Alpha)',
          device_info: 'Alpha',
          provider: 'claude',
          status: 'online',
          runtime_mode: 'local',
          last_seen_at: dec(24, 10, 41),
          owner_id: 'ada',
          metadata: {},
        },
      ]),
    );
    answerList({ last_run_status: 'skipped' });
    answerRuns({ ...failedRun, status: 'skipped' });
    await openPage();
    expect(answered('Last run')).toContain('Builder’s runtime was offline, so nothing ran.');
    await press('Open Runtimes');
    await phone.pass('1 second');
    const opened = ['Home', 'Autopilots', 'Autopilot', 'Runtimes'];
    expect(routes()).toEqual(opened);

    await press(/Alpha/);
    await phone.pass('1 second');
    expect(routes()).toEqual([...opened, 'Runtime']);
    await back();
    expect(routes()).toEqual(opened);
  });
});

describe('one that does not run', () => {
  test('stopped says why and that nothing is next, with one way on', async () => {
    answerList({ status: 'paused', pause_reason: 'agent_runtime_required', next_run_at: null });
    await openPage();
    expect(answered('State')).toEqual([
      'Stopped by the server',
      'Builder has no runtime to run on. Once it has one, someone can resume this in the browser.',
      'Open Builder',
    ]);
    expect(answered('Last run')).not.toContain('Open Builder');
    expect(answered('Next run')).toEqual([
      'Not while it is stopped',
      'Its schedule: every day at 07:00',
    ]);
  });

  test('stopped for its archived project names it in words only', async () => {
    answerList({
      status: 'paused',
      pause_reason: 'project_archived',
      next_run_at: null,
      last_run_status: 'pondering',
    });
    answerRuns();
    await openPage();
    expect(answered('State')).toEqual([
      'Stopped by the server',
      'Its project, selectrica, is archived. It starts again from the browser, with another project.',
    ]);
  });

  test('paused by a person says so', async () => {
    answerList({ status: 'paused', next_run_at: null });
    await openPage();
    expect(answered('State')).toEqual([
      'Paused',
      'It runs again once someone resumes it in the browser.',
    ]);
    expect(answered('Next run')[0]).toBe('Not while it is paused');
  });

  test('paused names only the schedule that is on', async () => {
    answerList({ status: 'paused', next_run_at: null });
    answerPage([schedule, { ...schedule, id: 't3', enabled: false, cron_expression: '0 9 * * *' }]);
    await openPage();
    expect(answered('Next run')).toEqual([
      'Not while it is paused',
      'Its schedule: every day at 07:00',
    ]);
  });

  test('late says when it was due and when that was checked', async () => {
    answerList({ next_run_at: dec(24, 8, 30) });
    await openPage();
    expect(answered('Next run')).toEqual([
      'Late: was due today at 08:30',
      'It is active and has not started. Checked 10:42.',
    ]);
  });

  test('past since the list was saved says that it is checking while a new list loads', async () => {
    answerList({ next_run_at: dec(24, 10, 50) });
    await openPage();
    await phone.stop();
    await phone.pass('20 minutes');
    const list = phone.hold('/api/autopilots');
    await phone.start('/workspace/autopilots/audit');
    await act(() => list.asked);
    await phone.pass('1 second');
    expect(answered('Next run')).toEqual(['Was today at 10:50', 'Checking what came of it…']);
  });

  test('past since the list was saved says that the phone does not know once the new list fails to load', async () => {
    answerList({ next_run_at: dec(24, 10, 50) });
    await openPage();
    await phone.stop();
    await phone.pass('20 minutes');
    phone.answer('/api/autopilots', () => json(500, {}));
    await phone.start('/workspace/autopilots/audit');
    await phone.pass('10 seconds');
    expect(answered('Next run')).toEqual([
      'Was today at 10:50',
      'What happened since is not on this phone.',
    ]);
  });

  test('held back by the allowance says until when', async () => {
    phone.answer('/api/autopilots/usage', () =>
      json(200, { reached: true, reset_at: new Date(2027, 0, 1).toISOString() }),
    );
    await openPage();
    expect(answered('Next run')).toEqual([
      'Not before 1 Jan',
      'The workspace’s run allowance is used up until then.',
    ]);
  });

  test('started by its webhook alone says when that was last called', async () => {
    answerList({ next_run_at: null, trigger_kinds: ['webhook'] });
    answerPage([{ ...webhook, enabled: true }]);
    await openPage();
    expect(answered('Next run')).toEqual([
      'When its webhook is called',
      'Last called 14 Dec, 16:20',
    ]);
  });
});

test('says that it works without an issue when it does', async () => {
  answerList({ execution_mode: 'run_only' });
  await openPage();
  expect(texts()).toEqual(
    expect.arrayContaining([
      'Every day at 07:00, starts Builder without an issue.',
      'Works without an issue',
    ]),
  );
});

test('does not say that a schedule that is off starts it', async () => {
  answerList({ next_run_at: null, trigger_kinds: ['webhook'] });
  answerPage([
    { ...schedule, enabled: false, next_run_at: null },
    { ...webhook, enabled: true },
  ]);
  await openPage();
  expect(texts()).toContain('When its webhook is called, makes an issue for Builder.');
});

test('a schedule set in another zone shows both times, and one with no words shows as written', async () => {
  answerPage([
    { ...schedule, timezone: 'Pacific/Kiritimati' },
    { ...schedule, id: 't3', cron_expression: '0 9 1-7 * 1', timezone: 'Europe/London' },
  ]);
  await openPage();
  expect(texts()).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^Every day at \d\d:00\. Set as 07:00, Kiritimati time\.$/),
      '0 9 1-7 * 1, Europe/London',
    ]),
  );
  expect(answered('Next run')[1]).toMatch(/^Set as \d\d:00, Kiritimati time$/);
});

test('shows the first lines of a long prompt, then all of it in place', async () => {
  const long = Array.from({ length: 400 }, (_, index) => `line ${index}`).join('\n');
  answerPage([schedule], long);
  await openPage();
  expect(texts()).not.toContain(long);
  await press('Show all of it');
  expect(texts()).toContain(long);
  expect(named('button')).not.toContain('Show all of it');
});

describe('its runs', () => {
  const skipped = [24, 23, 22, 21].map((day) =>
    run(`s${day}`, { ...failedRun, id: `s${day}`, status: 'skipped', triggered_at: dec(day, 7) }),
  );
  const older = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      run(`o${index}`, { triggered_at: dec(20, 9, 59 - index), source: 'manual' }),
    );

  test('skipped one after another are one row, which opens to them', async () => {
    answerList({ last_run_status: 'skipped' });
    answerRuns(...skipped, ...older(5));
    await openPage();
    const rows = () => texts().filter((text) => /skipped|^Skipped:|^Finished without/.test(text));
    expect(rows()).toEqual(['3 skipped', ...Array(3).fill('Finished without an issue')]);
    await press(/^3 skipped\. /);
    expect(
      rows().filter((text) => text === 'Skipped: the agent’s runtime was offline'),
    ).toHaveLength(3);
  });

  test('load twenty more at a time, then say that is all of them', async () => {
    // The list means the newest of them, or it depends on which loads last whether the page tells of that one above.
    answerList({ last_run_status: 'completed', last_run_at: dec(20, 9, 59) });
    answerRuns(...older(42));
    await openPage();
    expect(texts()).toContain('Recent runs · 41');
    await openAllRuns('All 42 runs');
    const count = () => texts().filter((text) => text === 'Finished without an issue').length;
    expect(texts()).toContain('42 runs, newest first');
    // The page's own four rows stay below.
    const under = count() - 20;
    await press('Load 20 more');
    await phone.pass('2 seconds');
    expect(count() - under).toBe(40);
    expect(screen.queryByText('That is all 42.')).not.toBeOnTheScreen();
    await press('Load 2 more');
    await phone.pass('2 seconds');
    expect(count() - under).toBe(42);
    expect(screen.getByText('That is all 42.')).toBeOnTheScreen();
    expect(named('button').filter((name) => name.startsWith('Load'))).toEqual([]);
  });

  test('are read in parts the server gives past a hundred, each run once', async () => {
    answerList({ last_run_status: 'skipped' });
    // Skipped ones are one row, which counts them.
    const each = Array.from({ length: 119 }, (_, index) => run(`s${index}`, { status: 'skipped' }));
    answerRuns(...each);
    await openPage();
    await openAllRuns('All 119 runs');
    for (let more = 0; more < 5; more += 1) {
      await press(/^Load \d+ more$/);
      await phone.pass('2 seconds');
    }
    expect(screen.getByText('That is all 119.')).toBeOnTheScreen();
    expect(screen.getAllByText('119 skipped')).not.toHaveLength(0);
  });

  test('keep what loaded when more fail, and try the same ones again', async () => {
    answerList({ last_run_status: 'completed' });
    answerRuns(...older(42));
    await openPage();
    await openAllRuns('All 42 runs');
    phone.answer(runsPath, () => json(503, {}));
    await press('Load 20 more');
    await othersAnswer();
    expect(screen.getAllByText('Finished without an issue').length).toBeGreaterThanOrEqual(20);
    expect(screen.queryByText('Load 20 more')).not.toBeOnTheScreen();
    answerRuns(...older(42));
    await act(async () =>
      screen.getAllByRole('button', { name: 'Try again' }).at(-1)?.props.onClick(),
    );
    await phone.pass('2 seconds');
    expect(screen.getByText('Load 2 more')).toBeOnTheScreen();
  });
});

describe('kept current', () => {
  const both = () => [requests(page), requests(runsPath)] as const;

  test('loads again on its own live message, on a pull and when the connection is back', async () => {
    await openPage();
    let [pages, runs] = both();
    const reloads = async () => {
      await phone.pass('3 seconds');
      const [pagesNow, runsNow] = both();
      const grew = [pagesNow > pages, runsNow > runs];
      [pages, runs] = [pagesNow, runsNow];
      return grew;
    };
    await phone.event('autopilot:run_done', { autopilot_id: 'other', run_id: 'x' });
    expect(await reloads()).toEqual([false, false]);
    await phone.event('autopilot:run_done', { autopilot_id: 'audit', run_id: 'x' });
    expect(await reloads()).toEqual([true, true]);
    await phone.event('autopilot:updated', { autopilot: { id: 'audit' } });
    expect(await reloads()).toEqual([true, true]);
    await pullToRefresh(screen.getByText('Dependency audit'));
    expect(await reloads()).toEqual([true, true]);
    await phone.disconnect();
    await phone.pass('5 seconds');
    phone.reconnect();
    await phone.pass('1 minute');
    expect(await reloads()).toEqual([true, true]);
  });

  test('is dated once when only the list of autopilots could not be loaded again', async () => {
    await openPage();
    expect(texts().join()).not.toMatch(/Saved /);
    phone.answer('/api/autopilots', () => json(503, {}));
    await phone.event('autopilot:updated', { autopilot: { id: 'audit' } });
    await phone.pass('5 seconds');
    await othersAnswer();
    expect(texts().filter((text) => /^Saved /.test(text))).toHaveLength(1);
  });

  test('says that it is gone once the list no longer has it, and leads back', async () => {
    await openPage();
    phone.answer('/api/autopilots', () => json(200, { autopilots: [], total: 0 }));
    phone.answer(page, () => json(404, {}));
    phone.answer(runsPath, () => json(404, {}));
    await phone.event('autopilot:deleted', { autopilot_id: 'audit' });
    await phone.pass('3 seconds');
    expect(screen.getByText('This autopilot is no longer in the workspace.')).toBeOnTheScreen();
    await press('Back to autopilots');
    expect(routes()).toEqual(['Home', 'Autopilots']);
  });
});
