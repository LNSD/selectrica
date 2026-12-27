/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { TaskId } from '../../client/tasks';
import type { EndedRun } from '../../services/runs';
import { barsSpoken, plainText, runEntry, tookText, weekLine } from './run-messages';

const now = Date.parse('2026-12-25T09:41:00Z');
const run = (fields: Partial<EndedRun> = {}): EndedRun => ({
  id: TaskId.make('run'),
  outcome: 'completed',
  ended: now - 2 * 60 * 60_000,
  took: 6 * 60_000,
  issue: undefined,
  asked: undefined,
  kind: undefined,
  reason: undefined,
  restricted: false,
  ...fields,
});
const issue = { id: 'i', identifier: 'APP-7', title: 'Draw the bar' };

describe('how long something took', () => {
  it.each([
    [32, '1 s'],
    [45_000, '45 s'],
    [59_600, '1 min'],
    [90_000, '2 min'],
    [3_590_000, '1 h'],
    [72 * 60_000, '1 h 12 min'],
  ])('%d ms reads %s', (milliseconds, text) => {
    expect(tookText(milliseconds)).toBe(text);
  });
});

describe('the line of the week', () => {
  it.each([
    [{ succeeded: 95, average: 480_000 }, '95% succeeded · 8 min on average'],
    [{ succeeded: 0 }, '0% succeeded'],
    [{ average: 480_000 }, '8 min on average'],
    [{}, ''],
  ])('of %j reads %j', (known, text) => {
    expect(weekLine({ total: 1, days: [], ...known })).toBe(text);
  });

  it('speaks each day, with its failed runs', () => {
    expect(
      barsSpoken([
        { total: 3, failed: 0 },
        { total: 5, failed: 1 },
      ]),
    ).toBe('Runs on each of the last 7 days: 3, 5 with 1 failed');
  });
});

describe('a run that ended', () => {
  it('has its outcome, its issue, when it ended and how long it took', () => {
    expect(runEntry(run({ asked: 'Please look', kind: 'comment' }), issue, now)).toEqual({
      id: 'run',
      kind: 'done',
      short: 'APP-7 · Completed',
      title: 'Draw the bar',
      aside: '2 h ago · 6 min',
    });
  });

  it.each([
    ['the text that asked for it', { asked: 'Please look', kind: 'comment' }, 'Please look'],
    ['its kind', { kind: 'chat' }, 'Chat'],
    ['its kind when the text has no words', { asked: ' ** ', kind: 'chat' }, 'Chat'],
    ['a private project', { kind: 'comment', restricted: true }, 'Work in a private project'],
    ['nothing the app knows', { kind: 'constructor' }, 'Other work'],
  ] as const)('with no issue held is named by %s', (_, fields, title) => {
    expect(runEntry(run(fields), undefined, now)).toMatchObject({ short: 'Completed', title });
  });

  it('with no issue held has no title when all that is known is that it was work on one', () => {
    const entry = runEntry(run({ kind: 'direct' }), undefined, now);
    expect(entry.short).toBe('Completed');
    expect(entry.title).toBeUndefined();
  });

  it.each([
    ['runtime_offline', 'The runtime went offline'],
    ['agent_error.provider_quota_limit', 'The AI provider’s usage limit was reached'],
    ['agent_error.unknown', undefined],
    ['constructor', undefined],
    ['fatal: token abc at /home/someone', undefined],
    [undefined, undefined],
  ])('that failed with %s says %s', (reason, detail) => {
    const entry = runEntry(run({ outcome: 'failed', reason }), undefined, now);
    expect(entry).toMatchObject({ kind: 'error', short: 'Failed' });
    expect(entry.detail).toBe(detail);
  });

  it('that was cancelled before it started tells neither a time it took nor a reason', () => {
    const entry = runEntry(
      run({ outcome: 'cancelled', took: undefined, reason: 'timeout' }),
      undefined,
      now,
    );
    expect(entry).toMatchObject({ kind: 'neutral', short: 'Cancelled', aside: '2 h ago' });
    expect(entry.detail).toBeUndefined();
  });
});

describe('the text that asked for a run', () => {
  it.each([
    ['[@Builder](mention://agent/7f-21) please **look** again', '@Builder please look again'],
    ['see [APP-1](mention://issue/7f-21) and `just test`', 'see APP-1 and just test'],
    ['ask [@Dana \\[QA\\]](mention://member/7f-21) now', 'ask @Dana [QA] now'],
    ['a long comment for [@Builder](mention://agent/7f…', 'a long comment for @Builder…'],
    ['![shot](https://host.test/7f-21.png) wrong', 'shot wrong'],
  ])('%s reads %s, with no link target', (markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });
});
