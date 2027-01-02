/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { AutopilotId } from '../../client/autopilots';
import type { KeptAutopilot } from '../../services/autopilots';
import { rowText, sinceText } from './messages';
import { hasUntoldRun, inGroups, narrowed, type Reading, rowMarkOf } from './standing';
import { summaryLine } from './tile';

/** A time in December 2026, on the phone's own clock. */
const dec = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime();
const now = dec(24, 10, 42);
const nextYear = new Date(2027, 0, 1, 0, 0).getTime();

const fresh: Reading = { now, loadedAt: now, stale: false, heldUntil: undefined };
const saved: Reading = { ...fresh, loadedAt: dec(23, 18, 4), stale: true };
const held: Reading = { ...fresh, heldUntil: nextYear };

/** One that made an issue at 09:00 and runs again at 18:00, unless `over` says otherwise. */
const autopilot = (over: Partial<KeptAutopilot> & { without?: ReadonlyArray<string> } = {}) => {
  const { without = [], ...fields } = over;
  const whole: KeptAutopilot = {
    id: AutopilotId.make(fields.title ?? 'Daily triage'),
    title: 'Daily triage',
    status: 'active',
    lastRunAt: dec(24, 9),
    lastRun: 'issue_created',
    nextRunAt: dec(24, 18),
    triggers: ['schedule'],
    ...fields,
  };
  return Object.fromEntries(
    Object.entries(whole).filter(([field]) => !without.includes(field)),
  ) as unknown as KeptAutopilot;
};
const onRequest = { without: ['nextRunAt'], triggers: ['webhook'] };
const paused = { status: 'paused', without: ['nextRunAt'] };

/** What a row says, with every time written as on a 24-hour clock whatever the locale of the test. */
const said = (kept: KeptAutopilot, reading = fresh, isNews = false) => {
  const [group] = inGroups([kept]);
  return {
    mark: rowMarkOf(kept, reading, isNews),
    group: group?.group,
    sentence: plain(rowText(kept, reading, isNews)),
  };
};
const plain = (text: string) =>
  text
    .replace(/(\d\d):(\d\d)\s?(AM|PM)/g, (_, hour, minute, half) => {
      const inDay = (Number(hour) % 12) + (half === 'PM' ? 12 : 0);
      return `${String(inDay).padStart(2, '0')}:${minute}`;
    })
    .replace(/\b(Jan|Nov|Dec) (\d+)/g, '$2 $1');

describe('a row', () => {
  test.each<[string, KeptAutopilot, Reading, ReturnType<typeof said>]>([
    [
      'failed',
      autopilot({ lastRun: 'failed', lastRunAt: dec(24, 7), nextRunAt: dec(25, 7) }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed 07:00 · next tomorrow 07:00' },
    ],
    [
      'failed before the server noted a time',
      autopilot({ lastRun: 'failed', without: ['lastRunAt'] }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed · next 18:00' },
    ],
    [
      'failed, with the next run late too',
      autopilot({ lastRun: 'failed', lastRunAt: dec(24, 7), nextRunAt: dec(24, 8, 30) }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed 07:00 · was due 08:30' },
    ],
    [
      'failed, then paused',
      autopilot({ ...paused, lastRun: 'failed' }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed 09:00 · paused' },
    ],
    [
      'stopped with no runtime',
      autopilot({ ...paused, stopReason: 'agent_runtime_required', lastRunAt: dec(22, 16) }),
      fresh,
      {
        mark: 'stopped',
        group: 'needs-you',
        sentence: 'Stopped by the server: its agent has no runtime',
      },
    ],
    [
      'stopped with its project archived, never run',
      autopilot({
        ...paused,
        stopReason: 'project_archived',
        without: ['nextRunAt', 'lastRunAt', 'lastRun'],
      }),
      fresh,
      {
        mark: 'stopped',
        group: 'needs-you',
        sentence: 'Stopped by the server: its project is archived',
      },
    ],
    [
      'stopped with its member removed',
      autopilot({ ...paused, stopReason: 'member_removed' }),
      fresh,
      {
        mark: 'stopped',
        group: 'needs-you',
        sentence: 'Stopped by the server: the member it runs for was removed',
      },
    ],
    [
      'stopped for a reason it does not know, after a failure',
      autopilot({ ...paused, stopReason: 'moon_phase', lastRun: 'failed' }),
      fresh,
      {
        mark: 'stopped',
        group: 'needs-you',
        sentence: 'Stopped by the server',
      },
    ],
    [
      'running',
      autopilot({ lastRun: 'running' }),
      fresh,
      { mark: 'running', group: 'next-up', sentence: 'Running since 09:00 · next 18:00' },
    ],
    [
      'about to run',
      autopilot({ lastRun: 'pending' }),
      fresh,
      { mark: 'running', group: 'next-up', sentence: 'Running since 09:00 · next 18:00' },
    ],
    [
      'made an issue',
      autopilot(),
      fresh,
      { mark: 'scheduled', group: 'next-up', sentence: 'Today 18:00' },
    ],
    [
      'finished',
      autopilot({ lastRun: 'completed', lastRunAt: dec(21, 9), nextRunAt: dec(28, 9) }),
      fresh,
      {
        mark: 'scheduled',
        group: 'next-up',
        sentence: '28 Dec 09:00',
      },
    ],
    [
      'skipped',
      autopilot({ lastRun: 'skipped' }),
      fresh,
      { mark: 'skipped', group: 'next-up', sentence: 'Skipped 09:00 · next 18:00' },
    ],
    [
      'late',
      autopilot({ lastRunAt: dec(23, 20, 30), nextRunAt: dec(24, 8, 30) }),
      fresh,
      {
        mark: 'late',
        group: 'next-up',
        sentence: 'Late: was due 08:30',
      },
    ],
    [
      'due five minutes ago, which is not late yet',
      autopilot({ nextRunAt: dec(24, 10, 37) }),
      fresh,
      { mark: 'scheduled', group: 'next-up', sentence: 'Today 10:37' },
    ],
    [
      'overdue in a saved copy, never late',
      autopilot({ lastRunAt: dec(23, 18), nextRunAt: dec(24, 9) }),
      saved,
      {
        mark: 'scheduled',
        group: 'next-up',
        sentence: 'Next was 09:00',
      },
    ],
    [
      'overdue since the list loaded, which does not say what became of it',
      autopilot({ nextRunAt: dec(24, 10, 30) }),
      { ...fresh, loadedAt: dec(24, 10, 20) },
      { mark: 'scheduled', group: 'next-up', sentence: 'Next was 10:30' },
    ],
    [
      'overdue while the allowance is used up, which explains it',
      autopilot({ nextRunAt: dec(24, 8) }),
      held,
      { mark: 'scheduled', group: 'next-up', sentence: 'Next after 1 Jan' },
    ],
    [
      'never ran',
      autopilot({ without: ['lastRun', 'lastRunAt'], nextRunAt: dec(28, 9, 30) }),
      fresh,
      { mark: 'scheduled', group: 'next-up', sentence: '28 Dec 09:30' },
    ],
    [
      'never ran, with nothing to start it',
      autopilot({ triggers: [], without: ['lastRun', 'lastRunAt', 'nextRunAt'] }),
      fresh,
      { mark: 'waiting', group: 'on-request', sentence: 'Not run yet' },
    ],
    [
      'never ran, started by a webhook',
      autopilot({ triggers: ['webhook'], without: ['lastRun', 'lastRunAt', 'nextRunAt'] }),
      fresh,
      { mark: 'waiting', group: 'on-request', sentence: 'Not run yet · runs on a webhook' },
    ],
    [
      'started by a webhook',
      autopilot({ ...onRequest, lastRun: 'completed', lastRunAt: dec(23, 16, 20) }),
      fresh,
      {
        mark: 'ran',
        group: 'on-request',
        sentence: 'Ran yesterday 16:20 · runs on a webhook',
      },
    ],
    [
      'started by an API call',
      autopilot({ ...onRequest, triggers: ['api'], lastRun: 'completed' }),
      fresh,
      { mark: 'ran', group: 'on-request', sentence: 'Ran 09:00 · runs on an API call' },
    ],
    [
      'active with nothing to start it',
      autopilot({ ...onRequest, triggers: [], lastRun: 'completed', lastRunAt: dec(3, 12) }),
      fresh,
      {
        mark: 'ran',
        group: 'on-request',
        sentence: 'Ran 3 Dec 12:00 · nothing starts it',
      },
    ],
    [
      'paused by a person',
      autopilot({ ...paused, lastRunAt: new Date(2026, 10, 12, 8).getTime() }),
      fresh,
      { mark: 'paused', group: 'paused', sentence: 'Paused · last ran 12 Nov 08:00' },
    ],
    [
      'paused before it ever ran',
      autopilot({ ...paused, without: ['nextRunAt', 'lastRun', 'lastRunAt'] }),
      fresh,
      { mark: 'paused', group: 'paused', sentence: 'Paused · not run yet' },
    ],
    [
      'in a last-run state it does not know',
      autopilot({ lastRun: 'pondering' }),
      fresh,
      {
        mark: 'unknown',
        group: 'next-up',
        sentence: 'Last run 09:00, state not known to this app · next 18:00',
      },
    ],
    [
      'from a server that says neither how it ran nor what is next',
      autopilot({ without: ['lastRun', 'nextRunAt'], triggers: [] }),
      fresh,
      { mark: 'ran', group: 'on-request', sentence: 'Last ran 09:00' },
    ],
    [
      'in a state of its own it does not know',
      autopilot({ status: 'resting', without: ['nextRunAt'] }),
      fresh,
      {
        mark: 'unknown',
        group: 'next-up',
        sentence: 'Made an issue 09:00 · state not known to this app',
      },
    ],
  ])('%s', (_, kept, reading, expected) => {
    expect(said(kept, reading)).toEqual(expected);
  });

  test('says how the last run went while that is news, before its next run', () => {
    expect(said(autopilot(), fresh, true)).toEqual({
      mark: 'ran',
      group: 'next-up',
      sentence: 'Made an issue 09:00 · next 18:00',
    });
  });
});

test('groups keep their order, the soonest next run first and elsewhere the latest run first', () => {
  const named = (title: string, over: Parameters<typeof autopilot>[0]) =>
    autopilot({ title, ...over });
  const groups = inGroups([
    named('paused earlier', { ...paused, lastRunAt: dec(1, 9) }),
    named('paused later', { ...paused, lastRunAt: dec(2, 9) }),
    named('requested', onRequest),
    named('requested, never ran', { ...onRequest, without: ['nextRunAt', 'lastRunAt'] }),
    named('evening', { nextRunAt: dec(24, 18) }),
    named('noon', { nextRunAt: dec(24, 12) }),
    named('no time given', { without: ['nextRunAt'] }),
    named('stopped', { ...paused, stopReason: 'x', lastRunAt: dec(22, 9) }),
    named('failed', { lastRun: 'failed' }),
  ]);
  expect(groups.map(({ group, items }) => [group, items.map(({ title }) => title)])).toEqual([
    ['needs-you', ['failed', 'stopped']],
    ['next-up', ['noon', 'evening', 'no time given']],
    ['on-request', ['requested', 'requested, never ran']],
    ['paused', ['paused later', 'paused earlier']],
  ]);
});

test('narrowing counts a state it does not know under neither active nor paused', () => {
  const sets = narrowed([
    autopilot(),
    autopilot(paused),
    autopilot({ ...paused, stopReason: 'x' }),
    autopilot({ status: 'resting' }),
  ]);
  expect([sets.all, sets.active, sets.paused].map(({ length }) => length)).toEqual([4, 1, 2]);
});

describe('the line of what ran since the last visit', () => {
  const since = dec(23, 18, 4);
  const runs = ['issue_created', 'skipped', 'failed', 'completed', 'running', 'pondering'].map(
    (lastRun) => autopilot({ lastRun }),
  );
  test('counts the runs by how they ended, failures first', () => {
    const line = sinceText([...runs, autopilot({ lastRunAt: since })], since, now);
    expect(plain(line ?? '')).toBe(
      'Since yesterday, 18:04: 1 failed, 1 skipped, 1 running, 2 ran, 1 not known',
    );
  });
  test('is absent on a first visit and when nothing ran', () => {
    expect(sinceText(runs, undefined, now)).toBeUndefined();
    expect(sinceText(runs, now, now)).toBeUndefined();
  });
});

describe('the line under the title of the list', () => {
  const kinds = [
    autopilot({ lastRun: 'failed' }),
    autopilot({ ...paused, stopReason: 'x' }),
    autopilot({ nextRunAt: dec(24, 8, 30) }),
    autopilot({ lastRun: 'running' }),
    autopilot(),
    autopilot({ without: ['lastRun', 'lastRunAt'] }),
    autopilot(onRequest),
    autopilot(paused),
  ];
  test.each<[string, Parameters<typeof summaryLine>[0], Reading, ReadonlyArray<string>]>([
    [
      'each once, what needs a person first',
      { autopilots: kinds, unreadable: 1 },
      fresh,
      [
        '1 failed',
        '1 stopped',
        '1 late',
        '1 running',
        '2 scheduled',
        '1 on request',
        '1 paused',
        '1 not shown',
      ],
    ],
    [
      'nothing of now from a saved copy',
      { autopilots: kinds, unreadable: 0 },
      saved,
      ['1 failed', '1 stopped', '4 scheduled', '1 on request', '1 paused'],
    ],
    ['that there are none', { autopilots: [], unreadable: 0 }, fresh, ['None yet']],
  ])('counts %s', (_, list, reading, parts) => {
    expect(summaryLine(list, reading)).toEqual({ parts });
  });
});

test('a list is asked for again only for a run that came due after it loaded and is past its time', () => {
  const due = [autopilot({ nextRunAt: dec(24, 10, 30) })];
  const before = { ...fresh, loadedAt: dec(24, 10, 20) };
  expect(hasUntoldRun(due, before)).toBe(true);
  expect(hasUntoldRun([...due, autopilot()], before)).toBe(true);
  expect(hasUntoldRun(due, { ...before, now: dec(24, 10, 35) })).toBe(false);
  expect(hasUntoldRun(due, fresh)).toBe(false);
  expect(hasUntoldRun(due, { ...before, heldUntil: nextYear })).toBe(false);
  expect(
    hasUntoldRun([autopilot({ ...paused, nextRunAt: dec(24, 10, 30), without: [] })], before),
  ).toBe(false);
});
