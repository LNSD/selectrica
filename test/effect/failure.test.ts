/** @module-tag unit */
import { describe, it } from '@effect/vitest';
import { assertExitFailure, assertFailure } from '@effect/vitest/utils';
import { Cause, Effect, Schema } from 'effect';

class IssueNotFound extends Schema.TaggedError<IssueNotFound>()('IssueNotFound', {
  key: Schema.String,
}) {}

const findIssue = (key: string) =>
  key === 'SEL-1'
    ? Effect.succeed({ key, title: 'First' })
    : Effect.fail(new IssueNotFound({ key }));

describe('a typed failure', () => {
  it.effect('fails with the missing key, asserted on the exit', () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(findIssue('SEL-404'));
      assertExitFailure(exit, Cause.fail(new IssueNotFound({ key: 'SEL-404' })));
    }),
  );

  it.effect('fails with the missing key, asserted on a result', () =>
    Effect.gen(function* () {
      const result = yield* Effect.result(findIssue('SEL-404'));
      assertFailure(result, new IssueNotFound({ key: 'SEL-404' }));
    }),
  );
});
