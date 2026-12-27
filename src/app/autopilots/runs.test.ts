/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import type { KeptRun, ReadRuns } from '../../services/autopilot-page';
import type { KeptAutopilot } from '../../services/autopilots';
import { inRows, lastOf } from './runs';

const run = (id: string, over: Partial<KeptRun> = {}): KeptRun => ({
  id,
  status: 'completed',
  source: 'schedule',
  at: 1_000_000,
  issue: undefined,
  code: undefined,
  said: undefined,
  ...over,
});
const skipped = (id: string) => run(id, { status: 'skipped' });

describe('the rows of the runs', () => {
  const said = (runs: ReadonlyArray<KeptRun>, isAll = true) =>
    inRows({ runs, isAll }).map((row) =>
      row.kind === 'run' ? row.run.id : `${row.runs.length}${row.mayGoOn ? '+' : ''}`,
    );

  test('fold only what was skipped one after another, and leave one alone as it is', () => {
    expect(said([skipped('a'), run('b'), skipped('c'), skipped('d'), run('e')])).toEqual([
      'a',
      'b',
      '2',
      'e',
    ]);
  });

  test('say that more may have been skipped only where the read ended', () => {
    const runs = [skipped('a'), skipped('b'), run('c'), skipped('d'), skipped('e')];
    expect(said(runs, false)).toEqual(['2', 'c', '2+']);
    expect(said(runs)).toEqual(['2', 'c', '2']);
  });
});

describe('the last run', () => {
  const listed = {
    status: 'active',
    triggers: [],
    lastRun: 'failed',
    lastRunAt: 1_000_500,
  } as unknown as KeptAutopilot;
  const read = (first: KeptRun | undefined, loadedAt: number): ReadRuns => ({
    runs: first === undefined ? [] : [first],
    seen: 1,
    unreadable: 0,
    total: 1,
    isAll: true,
    loadedAt,
  });
  const last = (first: KeptRun | undefined, loadedAt: number, autopilot = listed) =>
    lastOf(autopilot, 5_000_000, read(first, loadedAt));
  const failed = run('r', { status: 'failed' });

  test('is the list’s until its own entry has loaded', () => {
    expect(lastOf(listed, 5_000_000, undefined)).toEqual({ outcome: 'failed', at: 1_000_500 });
    expect(last(undefined, 6_000_000).run).toBeUndefined();
  });

  test('is its own entry when that is the one the list means, however old', () => {
    expect(last(failed, 4_000_000)).toEqual({ outcome: 'failed', at: 1_000_000, run: failed });
  });

  test('never takes the reason of an older run for that of a newer one', () => {
    const newer = { ...listed, lastRunAt: 2_000_000 };
    expect(last(failed, 4_000_000, newer)).toEqual({ outcome: 'failed', at: 2_000_000 });
    expect(last({ ...failed, status: 'completed' }, 4_000_000)).toEqual({
      outcome: 'failed',
      at: 1_000_500,
    });
  });

  test('is whichever loaded later when the two differ', () => {
    expect(last(run('r', { status: 'running', at: 3_000_000 }), 6_000_000)).toMatchObject({
      outcome: 'running',
      at: 3_000_000,
    });
  });

  test('that failed before it started is newer than the time the list gives', () => {
    const early = run('r', { status: 'failed', at: 4_000_000 });
    expect(last(early, 4_500_000)).toMatchObject({ outcome: 'failed', at: 4_000_000 });
  });
});
