/** @module-tag contract */
// The soundness half of the recorded-exchange check (adr-006 decision 13), run with no server: a failure is a
// defect in a stored exchange or in the client, and fails the unit job. The claim half is claim.test.ts.
import { describe, expect, it } from '@effect/vitest';
import { Effect } from 'effect';
import { HttpClientRequest } from 'effect/http';
import releases from '../../multica-releases.json' with { type: 'json' };
import { readSignedIn } from '../../src/client/call';
import { tolerantArray } from '../../src/client/tolerant';
import { inWorkspace } from '../../src/client/workspace';
import { Workspace, WorkspaceId } from '../../src/client/workspaces';
import { calls } from './calls';
import { check, type Recorded } from './check';
import type { Exchange } from './exchange';
import { load } from './fixtures';
import { outcomes } from './outcomes';

const recorded = load();
const lower = releases.lower.tag;

/** The stored exchanges with one exchange replaced. */
const withExchange = (
  tag: string,
  id: string,
  change: (exchange: Exchange) => Exchange | undefined,
): Recorded => {
  const copy = new Map([...recorded].map(([key, stored]) => [key, new Map(stored)]));
  const stored = copy.get(tag);
  const exchange = stored?.get(id);
  if (stored === undefined || exchange === undefined) throw new Error(`no ${id} at ${tag}`);
  const changed = change(structuredClone(exchange));
  if (changed === undefined) stored.delete(id);
  else stored.set(id, changed);
  return copy;
};

describe('the recorded exchanges at both bounds', () => {
  it.effect('name their bound, and the client still builds each request and reads each reply', () =>
    Effect.gen(function* () {
      const report = yield* check(releases, outcomes, recorded, calls);
      expect(report.problems).toEqual([]);
    }),
  );

  it.effect('name each outcome with no exchange and its reason', () =>
    Effect.gen(function* () {
      const report = yield* check(releases, outcomes, recorded, calls);
      expect(report.unproven).toContain(
        'OUT-009 at v0.15.0: absent, no general API limit before Multica v0.17.0',
      );
    }),
  );

  it.effect('fail when the client sends no request', () =>
    Effect.gen(function* () {
      const report = yield* check(releases, outcomes, recorded, {
        ...calls,
        workspaces: Effect.succeed([]),
      });
      expect(report.problems).toContain(`OUT-002 at ${lower}: the client sent no request`);
    }),
  );

  it.effect('leave the claim unmet when an exchange is deleted', () =>
    Effect.gen(function* () {
      const report = yield* check(
        releases,
        outcomes,
        withExchange(lower, 'OUT-002', () => undefined),
        calls,
      );
      expect(report.missing).toContain(`OUT-002 at ${lower}: owed, no exchange is stored`);
    }),
  );

  it.effect.each([releases.lower, releases.upper])(
    "fail when an exchange's SHA is changed at $tag",
    (release) =>
      Effect.gen(function* () {
        const changed = withExchange(release.tag, 'OUT-001', (exchange) => ({
          ...exchange,
          release: { ...exchange.release, sha: `${exchange.release.sha.slice(0, -1)}0` },
        }));
        const report = yield* check(releases, outcomes, changed, calls);
        expect(report.problems).toContain(
          `OUT-001 at ${release.tag}: names ${release.tag} ${release.sha.slice(0, -1)}0, not ${release.tag} ${release.sha}`,
        );
      }),
  );

  it.effect("fail when an exchange names the other bound's tag", () =>
    Effect.gen(function* () {
      const changed = withExchange(lower, 'OUT-001', (exchange) => ({
        ...exchange,
        release: { ...exchange.release, tag: releases.upper.tag },
      }));
      const report = yield* check(releases, outcomes, changed, calls);
      expect(report.problems).toContain(
        `OUT-001 at ${lower}: names ${releases.upper.tag} ${releases.lower.sha}, not ${lower} ${releases.lower.sha}`,
      );
    }),
  );

  it.effect('fail when an exchange was recorded for another route', () =>
    Effect.gen(function* () {
      const changed = withExchange(lower, 'OUT-002', (exchange) => ({
        ...exchange,
        request: { ...exchange.request, path: '/api/other' },
      }));
      const report = yield* check(releases, outcomes, changed, calls);
      expect(report.problems).toContain(
        `OUT-002 at ${lower}: recorded for GET /api/other, not GET /api/workspaces`,
      );
    }),
  );

  it.effect('fail when the recorded method differs from the one the client sends', () =>
    Effect.gen(function* () {
      const changed = withExchange(lower, 'OUT-002', (exchange) => ({
        ...exchange,
        request: { ...exchange.request, method: 'POST' },
      }));
      const report = yield* check(releases, outcomes, changed, calls);
      expect(report.problems).toContain(`OUT-002 at ${lower}: method GET, recorded POST`);
    }),
  );

  it.effect("fail when the client's request adds a query", () =>
    Effect.gen(function* () {
      const queried = readSignedIn(
        'load workspaces',
        HttpClientRequest.get('/api/workspaces', { urlParams: { x: '1' } }),
        tolerantArray(Workspace),
      );
      const report = yield* check(releases, outcomes, recorded, { ...calls, workspaces: queried });
      expect(report.problems).toContain(`OUT-002 at ${lower}: query "x=1", recorded ""`);
    }),
  );

  it.effect('fail when an exchange is stored for an outcome decision 30 does not list', () =>
    Effect.gen(function* () {
      const copy = new Map([...recorded].map(([key, stored]) => [key, new Map(stored)]));
      const exchange = copy.get(lower)?.get('OUT-001');
      if (exchange === undefined) throw new Error(`no OUT-001 at ${lower}`);
      copy.get(lower)?.set('OUT-999', { ...exchange, outcome: 'OUT-999' });
      const report = yield* check(releases, outcomes, copy, calls);
      expect(report.problems).toContain(
        `OUT-999 at ${lower}: stored for an outcome adr-004 decision 30 does not list`,
      );
    }),
  );

  it.effect('fail when a failure reply is told as another kind', () =>
    Effect.gen(function* () {
      const changed = withExchange(lower, 'OUT-007', (exchange) => ({
        ...exchange,
        response: { ...exchange.response, status: 401 },
      }));
      const report = yield* check(releases, outcomes, changed, calls);
      expect(report.problems).toContain(
        `OUT-007 at ${lower}: the reply is told as signed-out, expected not-allowed`,
      );
    }),
  );

  it.effect('fail when a whole reply no longer decodes', () =>
    Effect.gen(function* () {
      const changed = withExchange(lower, 'OUT-001', (exchange) => ({
        ...exchange,
        response: { ...exchange.response, body: 'not an object' },
      }));
      const report = yield* check(releases, outcomes, changed, calls);
      expect(
        report.problems.some((problem) =>
          problem.startsWith(`OUT-001 at ${lower}: the reply does not decode`),
        ),
      ).toBe(true);
    }),
  );

  it.effect("fail when the client's request changes its path", () =>
    Effect.gen(function* () {
      const moved = readSignedIn(
        'load workspaces',
        HttpClientRequest.get('/api/workspaces/'),
        tolerantArray(Workspace),
      );
      const report = yield* check(releases, outcomes, recorded, { ...calls, workspaces: moved });
      expect(report.problems).toContain(
        `OUT-002 at ${lower}: path /api/workspaces/, recorded /api/workspaces`,
      );
    }),
  );

  it.effect("fail when the client's request carries a header the list says is absent", () =>
    Effect.gen(function* () {
      const inside = readSignedIn(
        'load workspaces',
        inWorkspace(WorkspaceId.make('a-workspace'))(HttpClientRequest.get('/api/workspaces')),
        tolerantArray(Workspace),
      );
      const report = yield* check(releases, outcomes, recorded, { ...calls, workspaces: inside });
      expect(report.problems).toContain(
        `OUT-002 at ${lower}: header x-workspace-id is a-workspace, expected absent`,
      );
    }),
  );

  it.effect('fail when a required property is removed from a recorded reply', () =>
    Effect.gen(function* () {
      const changed = withExchange(lower, 'OUT-002', (exchange) => ({
        ...exchange,
        response: {
          ...exchange.response,
          body: (exchange.response.body as Array<Record<string, unknown>>).map(
            ({ slug: _, ...rest }) => rest,
          ),
        },
      }));
      const report = yield* check(releases, outcomes, changed, calls);
      expect(report.problems).toContain(
        `OUT-002 at ${lower}: an item of the reply does not decode`,
      );
    }),
  );

  it.effect.each([
    ['an email address', 'someone@example.com'],
    ['a mul_ token', `mul_${'a1'.repeat(10)}`],
    ['a JWT', `eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.sig`],
  ])('fail when a fixture holds %s', ([what, value]) =>
    Effect.gen(function* () {
      const changed = withExchange(lower, 'OUT-002', (exchange) => ({
        ...exchange,
        response: { ...exchange.response, body: [{ owner: value }] },
      }));
      const report = yield* check(releases, outcomes, changed, calls);
      expect(report.problems).toContain(`OUT-002 at ${lower}: holds ${what}`);
    }),
  );
});
