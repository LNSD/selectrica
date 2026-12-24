/** @module-tag unit */
import { DateTime, Option } from 'effect';
import { describe, expect, test } from 'vitest';
import { resendAction, signInFailure } from './messages';

describe('resendAction', () => {
  test.each([
    [1, 'Send a new code in 0:01', 'Send a new code, available in 10 seconds'],
    [42_000, 'Send a new code in 0:42', 'Send a new code, available in 50 seconds'],
    [59_001, 'Send a new code in 1:00', 'Send a new code, available in 1 minute'],
    [61_000, 'Send a new code in 1:01', 'Send a new code, available in 1 minute 10 seconds'],
    [3_599_000, 'Send a new code in 59:59', 'Send a new code, available in 60 minutes'],
  ])('shows the seconds left of %i ms, and speaks them rounded up to ten', (left, label, name) => {
    expect(resendAction(left)).toEqual({ label, name });
  });

  test('names the action alone when there is no wait', () => {
    expect(resendAction(undefined)).toEqual({ label: 'Send a new code', name: 'Send a new code' });
  });
});

describe('signInFailure', () => {
  const now = DateTime.makeUnsafe('2026-12-24T14:42:14Z');

  test.each([
    [59, 'Wait 1 minute, then try again.'],
    [0, 'Wait a moment, then try again.'],
  ])('tells a stated wait of %i s as the time left', (seconds, next) => {
    const retryAt = Option.some(DateTime.add(now, { seconds }));

    expect(signInFailure({ kind: 'too-many-requests', nextStep: 'wait', retryAt }, now).next).toBe(
      next,
    );
  });
});
