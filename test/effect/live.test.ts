/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Clock, Effect } from 'effect';

describe('real services', () => {
  // Live because it checks a timestamp against the wall clock; TestClock starts at the epoch.
  it.live('reads the real time', () =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      expect(now).toBeGreaterThan(Date.parse('2026-01-01'));
    }),
  );
});
