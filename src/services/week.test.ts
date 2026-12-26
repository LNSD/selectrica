/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import type { AgentDay } from '../client/agent-activity';
import { AgentId } from '../client/agents';
import { toCopy, weekOf } from './week';

const builder = AgentId.make('builder');
const at = (text: string) => Date.parse(text);

/** The runs of one agent that ended on a day: finished, failed, cancelled. */
const day = (
  date: string,
  [finished, failed, cancelled]: readonly [number, number, number],
  fields: Partial<AgentDay> = {},
): AgentDay => ({
  agent_id: builder,
  bucket_at: `${date}T00:00:00Z`,
  task_count: finished + failed + cancelled,
  completed_count: finished,
  failed_count: failed,
  duration_ms: 0,
  duration_count: 0,
  ...fields,
});
const totals = (entries: ReadonlyArray<AgentDay>, now: string) =>
  weekOf(toCopy(entries, at(now)), builder, at(now)).days.map(({ total }) => total);

describe('the week of an agent', () => {
  it.each([
    ['at midday', '2026-12-25T12:00:00Z', [1, 0, 0, 0, 0, 0, 7]],
    ['in the first moment of a UTC day', '2026-12-25T00:00:00Z', [1, 0, 0, 0, 0, 0, 7]],
    ['in the last moment of a UTC day', '2026-12-25T23:59:59.999Z', [1, 0, 0, 0, 0, 0, 7]],
    ['once the next UTC day began', '2026-12-26T00:00:00Z', [0, 0, 0, 0, 0, 7, 0]],
    [
      'on a phone east of UTC, already on the 26th',
      '2026-12-26T01:00:00+13:00',
      [1, 0, 0, 0, 0, 0, 7],
    ],
    [
      'on a phone west of UTC, still on the 24th',
      '2026-12-24T20:00:00-08:00',
      [1, 0, 0, 0, 0, 0, 7],
    ],
    ['by a clock a day behind the server’s', '2026-12-24T12:00:00Z', [1, 0, 0, 0, 0, 0, 7]],
  ])('ends on the current UTC day %s', (_, now, days) => {
    const entries = [
      day('2026-12-18', [100, 0, 0]),
      day('2026-12-19', [1, 0, 0]),
      day('2026-12-25', [7, 0, 0]),
    ];
    expect(totals(entries, now)).toEqual(days);
  });

  it('counts a day the server gives twice once, and no other agent’s runs', () => {
    const entries = [
      day('2026-12-25', [2, 1, 0]),
      day('2026-12-25', [2, 1, 0]),
      day('2026-12-25', [50, 0, 0], { agent_id: AgentId.make('critic') }),
    ];
    const now = at('2026-12-25T12:00:00Z');
    expect(weekOf(toCopy(entries, now), builder, now)).toMatchObject({ total: 3, succeeded: 66 });
  });

  it.each([
    ['all finished', [4, 0, 0], { total: 4, succeeded: 100 }],
    ['one of many failed', [299, 1, 0], { total: 300, succeeded: 99 }],
    ['all failed', [0, 3, 0], { total: 3, succeeded: 0 }],
    ['cancelled ones are in the total alone', [3, 1, 6], { total: 10, succeeded: 75 }],
    ['only cancelled ones', [0, 0, 2], { total: 2 }],
    ['none', [0, 0, 0], { total: 0 }],
  ] as const)('tells the share that succeeded: %s', (_, runs, told) => {
    const now = at('2026-12-25T12:00:00Z');
    const { days, ...week } = weekOf(toCopy([day('2026-12-24', runs)], now), builder, now);
    expect(week).toEqual(told);
    expect(days[5]).toEqual({ total: told.total, failed: runs[1] });
  });

  it('averages over the runs, not over the days', () => {
    const now = at('2026-12-25T12:00:00Z');
    const entries = [
      day('2026-12-24', [9, 0, 0], { duration_ms: 9_000, duration_count: 9 }),
      day('2026-12-25', [1, 0, 1], { duration_ms: 11_000, duration_count: 1 }),
    ];
    expect(weekOf(toCopy(entries, now), builder, now).average).toBe(2_000);
  });

  it('counts an entry that could not be read, and none of it', () => {
    const now = at('2026-12-25T12:00:00Z');
    const copy = toCopy([{ _tag: 'UnreadableItem' }, day('2026-12-25', [1, 0, 0])], now);
    expect([copy.unreadable, copy.days.length]).toEqual([1, 1]);
  });

  it('keeps on the phone only the days it shows', () => {
    const entries = Array.from({ length: 30 }, (_, back) =>
      day(
        new Date(at('2026-12-25T00:00:00Z') - back * 86_400_000).toISOString().slice(0, 10),
        [1, 0, 0],
      ),
    );
    expect(toCopy(entries, at('2026-12-25T12:00:00Z')).days).toHaveLength(7);
  });
});
