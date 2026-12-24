/** @module-tag contract */
// The claim half of the recorded-exchange check (adr-006 decision 13): every owed outcome of adr-004 decision 30 has
// an exchange at both bounds. Run by `just check-claim` in the `claim` job, which is not a merge requirement: an
// unmet claim blocks a release, not a merge. It prints every outcome with no exchange at a bound, owed or not.
import { describe, expect, it } from '@effect/vitest';
import { Effect } from 'effect';
import releases from '../../multica-releases.json' with { type: 'json' };
import { calls } from './calls';
import { check } from './check';
import { load } from './fixtures';
import { outcomes } from './outcomes';

describe("the compatibility claim for the client's two routes", () => {
  it.effect('has an exchange for every owed outcome at both bounds', () =>
    Effect.gen(function* () {
      const report = yield* check(releases, outcomes, load(), calls);
      console.log(['claim not met:', ...report.missing].join('\n  '));
      console.log(
        ['not proven, with the reason adr-004 decision 30 gives:', ...report.unproven].join('\n  '),
      );
      expect(report.missing).toEqual([]);
    }),
  );
});
