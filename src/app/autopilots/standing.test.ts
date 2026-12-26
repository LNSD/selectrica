/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { AutopilotId } from '../../client/autopilots';
import type { KeptAutopilot } from '../../services/autopilots';
import { rowText, sinceText } from './messages';
import { hasUntoldRun, inGroups, markOf, narrowed, type Reading } from './standing';
import { tileLine } from './tile';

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
const said = (kept: KeptAutopilot, reading = fresh) => {
  const { sentence, who } = rowText(kept, 'Builder', reading);
  const [group] = inGroups([kept]);
  return {
    mark: markOf(kept, reading),
    group: group?.group,
    sentence: plain(sentence),
    who: plain(who),
  };
};
const plain = (text: string) =>
  text
    .replace(/(\d\d):(\d\d)\s?(AM|PM)/g, (_, hour, minute, half) => {
      const inDay = (Number(hour) % 12) + (half === 'PM' ? 12 : 0);
      return `${String(inDay).padStart(2, '0')}:${minute}`;
    })
    .replace(/\b(Jan|Nov|Dec) (\d+)/g, '$2 $1');
const who = 'Builder';

describe('a row', () => {
  test.each<[string, KeptAutopilot, Reading, ReturnType<typeof said>]>([
    [
      'failed',
      autopilot({ lastRun: 'failed', lastRunAt: dec(24, 7), nextRunAt: dec(25, 7) }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed 07:00 · next tomorrow, 07:00', who },
    ],
    [
      'failed before the server noted a time',
      autopilot({ lastRun: 'failed', without: ['lastRunAt'] }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed · next 18:00', who },
    ],
    [
      'failed, with the next run late too',
      autopilot({ lastRun: 'failed', lastRunAt: dec(24, 7), nextRunAt: dec(24, 8, 30) }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed 07:00 · was due 08:30', who },
    ],
    [
      'failed, then paused',
      autopilot({ ...paused, lastRun: 'failed' }),
      fresh,
      { mark: 'failed', group: 'needs-you', sentence: 'Failed 09:00 · paused', who },
    ],
    [
      'stopped with no runtime',
      autopilot({ ...paused, stopReason: 'agent_runtime_required', lastRunAt: dec(22, 16) }),
      fresh,
      {
        mark: 'stopped',
        group: 'needs-you',
        sentence: 'Stopped by the server: its agent has no runtime',
        who: 'Builder · last ran 22 Dec, 16:00',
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
        who,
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
        who: 'Builder · last ran 09:00',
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
        who: 'Builder · last ran 09:00',
      },
    ],
    [
      'running',
      autopilot({ lastRun: 'running' }),
      fresh,
      { mark: 'running', group: 'next-up', sentence: 'Running since 09:00 · next 18:00', who },
    ],
    [
      'about to run',
      autopilot({ lastRun: 'pending' }),
      fresh,
      { mark: 'running', group: 'next-up', sentence: 'Running since 09:00 · next 18:00', who },
    ],
    [
      'made an issue',
      autopilot(),
      fresh,
      { mark: 'ran', group: 'next-up', sentence: 'Made an issue 09:00 · next 18:00', who },
    ],
    [
      'finished',
      autopilot({ lastRun: 'completed', lastRunAt: dec(21, 9), nextRunAt: dec(28, 9) }),
      fresh,
      {
        mark: 'ran',
        group: 'next-up',
        sentence: 'Ran 21 Dec, 09:00 · next 28 Dec, 09:00',
        who,
      },
    ],
    [
      'skipped',
      autopilot({ lastRun: 'skipped' }),
      fresh,
      { mark: 'skipped', group: 'next-up', sentence: 'Skipped 09:00 · next 18:00', who },
    ],
    [
      'late',
      autopilot({ lastRunAt: dec(23, 20, 30), nextRunAt: dec(24, 8, 30) }),
      fresh,
      {
        mark: 'late',
        group: 'next-up',
        sentence: 'Late: was due 08:30, has not run',
        who: 'Builder · last ran yesterday, 20:30',
      },
    ],
    [
      'due five minutes ago, which is not late yet',
      autopilot({ nextRunAt: dec(24, 10, 37) }),
      fresh,
      { mark: 'ran', group: 'next-up', sentence: 'Made an issue 09:00 · next 10:37', who },
    ],
    [
      'overdue in a saved copy, never late',
      autopilot({ lastRunAt: dec(23, 18), nextRunAt: dec(24, 9) }),
      saved,
      {
        mark: 'ran',
        group: 'next-up',
        sentence: 'Made an issue yesterday, 18:00 · next was 09:00',
        who,
      },
    ],
    [
      'overdue since the list loaded, which does not say what became of it',
      autopilot({ nextRunAt: dec(24, 10, 30) }),
      { ...fresh, loadedAt: dec(24, 10, 20) },
      { mark: 'ran', group: 'next-up', sentence: 'Made an issue 09:00 · next was 10:30', who },
    ],
    [
      'overdue while the allowance is used up, which explains it',
      autopilot({ nextRunAt: dec(24, 8) }),
      held,
      { mark: 'ran', group: 'next-up', sentence: 'Made an issue 09:00 · next after 1 Jan', who },
    ],
    [
      'never ran',
      autopilot({ without: ['lastRun', 'lastRunAt'], nextRunAt: dec(28, 9, 30) }),
      fresh,
      { mark: 'waiting', group: 'next-up', sentence: 'Has not run yet · next 28 Dec, 09:30', who },
    ],
    [
      'started by a webhook',
      autopilot({ ...onRequest, lastRun: 'completed', lastRunAt: dec(23, 16, 20) }),
      fresh,
      {
        mark: 'ran',
        group: 'on-request',
        sentence: 'Ran yesterday, 16:20 · runs on a webhook',
        who,
      },
    ],
    [
      'started by an API call',
      autopilot({ ...onRequest, triggers: ['api'], lastRun: 'completed' }),
      fresh,
      { mark: 'ran', group: 'on-request', sentence: 'Ran 09:00 · runs on an API call', who },
    ],
    [
      'active with nothing to start it',
      autopilot({ ...onRequest, triggers: [], lastRun: 'completed', lastRunAt: dec(3, 12) }),
      fresh,
      {
        mark: 'waiting',
        group: 'on-request',
        sentence: 'Ran 3 Dec, 12:00 · nothing starts it',
        who,
      },
    ],
    [
      'paused by a person',
      autopilot({ ...paused, lastRunAt: new Date(2026, 10, 12, 8).getTime() }),
      fresh,
      { mark: 'paused', group: 'paused', sentence: 'Paused · last ran 12 Nov, 08:00', who },
    ],
    [
      'paused before it ever ran',
      autopilot({ ...paused, without: ['nextRunAt', 'lastRun', 'lastRunAt'] }),
      fresh,
      { mark: 'paused', group: 'paused', sentence: 'Paused · has not run yet', who },
    ],
    [
      'in a last-run state it does not know',
      autopilot({ lastRun: 'pondering' }),
      fresh,
      {
        mark: 'unknown',
        group: 'next-up',
        sentence: 'Last run 09:00, state not known to this app · next 18:00',
        who,
      },
    ],
    [
      'from a server that says neither how it ran nor what is next',
      autopilot({ without: ['lastRun', 'nextRunAt'], triggers: [] }),
      fresh,
      { mark: 'waiting', group: 'on-request', sentence: 'Last ran 09:00', who },
    ],
    [
      'in a state of its own it does not know',
      autopilot({ status: 'resting', without: ['nextRunAt'] }),
      fresh,
      {
        mark: 'unknown',
        group: 'next-up',
        sentence: 'Made an issue 09:00 · state not known to this app',
        who,
      },
    ],
  ])('%s', (_, kept, reading, expected) => {
    expect(said(kept, reading)).toEqual(expected);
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

describe('the line of the Auto tile', () => {
  const failed = autopilot({ lastRun: 'failed' });
  const stopped = autopilot({ ...paused, stopReason: 'x' });
  const running = autopilot({ lastRun: 'running', title: 'Stale PR sweep' });
  const late = autopilot({ nextRunAt: dec(24, 8, 30) });
  const called = autopilot({ ...onRequest, lastRunAt: dec(24, 9, 10) });
  const all = [failed, stopped, running, late, called];
  const next = 'next 18:00';

  test.each<[string, ReadonlyArray<KeptAutopilot>, Reading, ReadonlyArray<string>, string?]>([
    ['what needs a person', all, fresh, ['1 failed', '1 stopped'], 'failed'],
    ['one that failed, with none stopped', [failed, running], fresh, ['1 failed'], 'failed'],
    ['one the server stopped', [stopped, running], fresh, ['1 stopped'], 'stopped'],
    ['what runs', [running, late], fresh, ['Running', 'Stale PR sweep'], 'running'],
    ['several that run', [running, running], fresh, ['2 running'], 'running'],
    ['the allowance', [autopilot(), late], held, ['Waiting', 'until 1 Jan'], 'held'],
    [
      'the allowance, with one on request',
      [autopilot(), called],
      held,
      ['Waiting', 'until 1 Jan'],
      'held',
    ],
    ['what is late', [late, autopilot()], fresh, ['1 late', next], 'late'],
    ['that all ran', [autopilot(), autopilot(paused)], fresh, ['All ran', next], 'ran'],
    [
      'that all ran, one on request to its end',
      [autopilot(), { ...called, lastRun: 'completed' }],
      fresh,
      ['All ran', next],
      'ran',
    ],
    [
      'a skip, which did not run',
      [autopilot({ lastRun: 'skipped' })],
      fresh,
      ['1 active', next],
      'ran',
    ],
    ['only on request', [called, called, called], fresh, ['3 active', 'last ran 09:10'], 'ran'],
    ['on request, whatever the allowance', [called], held, ['1 active', 'last ran 09:10'], 'ran'],
    ['all paused', [autopilot(paused), autopilot(paused)], fresh, ['2 paused'], 'paused'],
    ['none', [], fresh, ['None yet']],
    [
      'a state it does not know',
      [autopilot({ lastRun: 'x' }), autopilot()],
      fresh,
      ['2 autopilots'],
    ],
    ['a server that does not say', [autopilot({ without: ['lastRun'] })], fresh, ['1 autopilot']],
    [
      'a run whose time passed since the list loaded',
      [autopilot({ nextRunAt: dec(24, 10, 30) }), autopilot()],
      { ...fresh, loadedAt: dec(24, 10, 20) },
      ['2 active', next],
      'ran',
    ],
    ['a saved copy, with no next run', [autopilot()], saved, ['All ran'], 'ran'],
    ['a saved copy, never late', [late], saved, ['All ran'], 'ran'],
    ['a saved copy, never running', [running, autopilot()], saved, ['2 active'], 'ran'],
    ['a saved copy that needs a person', all, saved, ['1 failed', '1 stopped'], 'failed'],
  ])('says %s', (_, autopilots, reading, parts, mark) => {
    const line = tileLine({ autopilots, unreadable: 0 }, reading);
    if (line === 'unknown') throw new Error('the line says nothing');
    expect({ parts: line.parts.map(plain), mark: line.mark }).toEqual({ parts, mark });
  });

  test('claims nothing of an entry it could not read', () => {
    expect(tileLine({ autopilots: [autopilot()], unreadable: 1 }, fresh)).toEqual({
      parts: ['2 autopilots'],
    });
    expect(tileLine({ autopilots: [], unreadable: 1 }, fresh)).toEqual({ parts: ['1 autopilot'] });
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
