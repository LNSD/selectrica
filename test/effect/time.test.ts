/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Fiber, Option, Ref, Schedule } from 'effect';
import { TestClock } from 'effect/testing';

// Fails twice, then succeeds; retried every second.
const flakyFetch = (attempts: Ref.Ref<number>) =>
  Ref.updateAndGet(attempts, (n) => n + 1).pipe(
    Effect.flatMap((n) => (n < 3 ? Effect.fail('unavailable' as const) : Effect.succeed('loaded'))),
    Effect.retry(Schedule.spaced('1 second')),
  );

describe('time', () => {
  it.effect('retries on a schedule without waiting for it', () =>
    Effect.gen(function* () {
      const attempts = yield* Ref.make(0);
      const fiber = yield* Effect.forkChild(flakyFetch(attempts));
      yield* TestClock.adjust('2 seconds');
      expect(yield* Fiber.join(fiber)).toBe('loaded');
      expect(yield* Ref.get(attempts)).toBe(3);
    }),
  );

  it.effect('times out a request that never answers', () =>
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Effect.never.pipe(Effect.timeoutOption('10 seconds')));
      yield* TestClock.adjust('10 seconds');
      expect(yield* Fiber.join(fiber)).toEqual(Option.none());
    }),
  );
});
