/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Effect } from 'effect';

const countOpen = (statuses: ReadonlyArray<string>) =>
  Effect.succeed(statuses.filter((status) => status !== 'done').length);

describe('countOpen', () => {
  it.effect('counts only unfinished issues when statuses are mixed', () =>
    Effect.gen(function* () {
      //* Given
      const statuses = ['todo', 'done', 'in_progress'];

      //* When
      const open = yield* countOpen(statuses);

      //* Then
      expect(open).toBe(2);
    }),
  );
});
