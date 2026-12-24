/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Option } from 'effect';
import { type AfterEnd, afterEnd, type End, type StopReason, type Tally } from './live-end';
import type { Frame } from './live-frame';
import { parameters } from './parameters';

/** An end before `auth_ack` in which the server said nothing. */
const anEnd = (over: Partial<End> = {}): End => ({
  acked: false,
  lastError: Option.none(),
  reason: 'closed',
  redialAtOnce: false,
  ...over,
});

const saying = (frame: Frame) => anEnd({ lastError: Option.some(frame) });

const backOff = (attempt: number, classifyFirst = false): AfterEnd => ({
  _tag: 'BackOff',
  attempt,
  classifyFirst,
});

const redialAtOnce: AfterEnd = { _tag: 'RedialAtOnce' };
const stop = (reason: Exclude<StopReason, 'signed-out'>): AfterEnd => ({ _tag: 'Stop', reason });

/** The next end before `auth_ack` is one that asks the server why. */
const beforeAsking: Tally = { attempt: 2, endsBeforeAck: parameters.classifyEvery - 1 };

const notMember: Frame = { error: 'not a member of this workspace' };

describe('afterEnd', () => {
  const rules: ReadonlyArray<{
    readonly rule: string;
    readonly tally: Tally;
    readonly end: End;
    readonly expected: readonly [Tally, AfterEnd];
  }> = [
    {
      rule: 'backs off with the current attempt, and counts it, after an end before auth_ack',
      tally: { attempt: 0, endsBeforeAck: 0 },
      end: anEnd(),
      expected: [{ attempt: 1, endsBeforeAck: 1 }, backOff(0)],
    },
    {
      rule: 'asks the server why at every third consecutive end before auth_ack',
      tally: beforeAsking,
      end: anEnd(),
      expected: [{ attempt: 3, endsBeforeAck: parameters.classifyEvery }, backOff(2, true)],
    },
    {
      rule: 'asks nothing at the end after a third one',
      tally: { attempt: 3, endsBeforeAck: parameters.classifyEvery },
      end: anEnd(),
      expected: [{ attempt: 4, endsBeforeAck: parameters.classifyEvery + 1 }, backOff(3)],
    },
    {
      rule: 'asks again at the sixth end',
      tally: { attempt: 5, endsBeforeAck: 2 * parameters.classifyEvery - 1 },
      end: anEnd(),
      expected: [{ attempt: 6, endsBeforeAck: 2 * parameters.classifyEvery }, backOff(5, true)],
    },
    {
      rule: 'starts the tally again after an accepted connection, and asks nothing',
      tally: beforeAsking,
      end: anEnd({ acked: true }),
      expected: [{ attempt: 1, endsBeforeAck: 0 }, backOff(0)],
    },
    {
      rule: 'starts the tally again after an accepted connection that ends in a stop',
      tally: beforeAsking,
      end: anEnd({ acked: true, lastError: Option.some(notMember) }),
      expected: [{ attempt: 0, endsBeforeAck: 0 }, stop('not-available-in-workspace')],
    },
    {
      rule: 'starts the tally again after an accepted connection that is redialled at once',
      tally: beforeAsking,
      end: anEnd({ acked: true, redialAtOnce: true }),
      expected: [{ attempt: 0, endsBeforeAck: 0 }, redialAtOnce],
    },
    {
      rule: 'redials at once on a third end, counting the end but not an attempt, and asks nothing',
      tally: beforeAsking,
      end: anEnd({ redialAtOnce: true }),
      expected: [{ attempt: 2, endsBeforeAck: parameters.classifyEvery }, redialAtOnce],
    },
    {
      rule: 'redials at once, and asks nothing, when the token was refused too',
      tally: { attempt: 0, endsBeforeAck: 0 },
      end: anEnd({ redialAtOnce: true, lastError: Option.some({ error: 'invalid token' }) }),
      expected: [{ attempt: 0, endsBeforeAck: 1 }, redialAtOnce],
    },
    {
      rule: 'stops rather than redials at once when the server said why',
      tally: { attempt: 0, endsBeforeAck: 0 },
      end: anEnd({ redialAtOnce: true, lastError: Option.some(notMember) }),
      expected: [{ attempt: 0, endsBeforeAck: 1 }, stop('not-available-in-workspace')],
    },
  ];

  it.each(rules)('$rule', ({ tally, end, expected }) => {
    expect(afterEnd(tally, end)).toEqual(expected);
  });

  const frames: ReadonlyArray<{
    readonly says: string;
    readonly frame: Frame;
    readonly expected: AfterEnd;
  }> = [
    // A request settles whether a refused token means signed out.
    { says: 'invalid token', frame: { error: 'invalid token' }, expected: backOff(0, true) },
    { says: 'invalid claims', frame: { error: 'invalid claims' }, expected: backOff(0, true) },
    {
      says: 'not a member of this workspace',
      frame: notMember,
      expected: stop('not-available-in-workspace'),
    },
    {
      says: 'account disabled',
      frame: { error: 'account disabled' },
      expected: stop('account-disabled'),
    },
    {
      says: 'the code account_deleted, whatever its sentence',
      frame: { error: 'invalid token', code: 'account_deleted' },
      expected: stop('account-deleted'),
    },
    {
      says: 'the code access_not_allowed, whatever its sentence',
      frame: { error: 'invalid token', code: 'access_not_allowed' },
      expected: stop('not-allowed-on-server'),
    },
    {
      says: 'membership lookup failed',
      frame: { error: 'membership lookup failed' },
      expected: backOff(0),
    },
    {
      says: 'failed to verify account access',
      frame: { error: 'failed to verify account access' },
      expected: backOff(0),
    },
    {
      says: 'auth timeout or read error',
      frame: { error: 'auth timeout or read error' },
      expected: backOff(0),
    },
    {
      says: 'expected auth message as first frame',
      frame: { error: 'expected auth message as first frame' },
      expected: backOff(0),
    },
    { says: 'an unknown sentence', frame: { error: 'something new' }, expected: backOff(0) },
    { says: 'an unknown code', frame: { error: 'x', code: 'new_code' }, expected: backOff(0) },
  ];

  it.each(frames)('gives $expected._tag when the last error frame says $says', (row) => {
    const [, next] = afterEnd({ attempt: 0, endsBeforeAck: 0 }, saying(row.frame));
    expect(next).toEqual(row.expected);
  });
});
