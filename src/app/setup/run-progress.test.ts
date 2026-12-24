/** @module-tag unit */
import { Cause } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { describe, expect, test } from 'vitest';
import type { Progress } from '../../client/server-check';
import { progressOf } from './run-progress';

describe('a run that has reported nothing', () => {
  test('is at the first step while it still runs', () => {
    expect(progressOf(AsyncResult.initial<Progress>(true))).toEqual({ _tag: 'At', step: 'reach' });
  });

  test('failed at the first step once a defect ended it', () => {
    const died = AsyncResult.failure<Progress>(Cause.die(new TypeError('broken')));

    expect(progressOf(died)).toEqual({
      _tag: 'Failed',
      problem: { step: 'reach', reason: 'app-error' },
    });
  });
});
