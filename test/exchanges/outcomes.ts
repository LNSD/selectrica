// The outcomes and compared headers of adr-004 decision 30, for `GET /api/config`, `GET /api/workspaces`, `GET /readyz` and the
// shared failure mapping. This file restates that list for the check; the record is the source, and a change here
// follows a change there.
import type { Failure } from '../../src/client/failure';
import type { Readiness } from '../../src/setup/check';

export type RouteId = 'config' | 'workspaces' | 'readiness';

export const routes: Readonly<Record<RouteId, { readonly method: string; readonly path: string }>> =
  {
    config: { method: 'GET', path: '/api/config' },
    workspaces: { method: 'GET', path: '/api/workspaces' },
    readiness: { method: 'GET', path: '/readyz' },
  };

/**
 * What the client must make of the stored reply: the decoded value, the failure kind of decision 11, or for
 * `GET /readyz` the readiness the setup check reads (decision 1).
 */
export type Expected =
  | { readonly decodes: true }
  | { readonly kind: Failure['kind'] }
  | { readonly readiness: Readiness };

/** At one bound: owed means an exchange from that bound must be stored; any other status names why none is. */
export type AtBound =
  | { readonly status: 'owed' }
  | { readonly status: 'absent' | 'not producible' | 'not recordable'; readonly reason: string };

export interface Outcome {
  readonly id: string;
  readonly route: RouteId;
  readonly expected: Expected;
  readonly lower: AtBound;
  readonly upper: AtBound;
}

const owed: AtBound = { status: 'owed' };
const at = (status: Exclude<AtBound['status'], 'owed'>, reason: string): AtBound => ({
  status,
  reason,
});

/** Every row of decision 30 that names a reply from these routes. Rows OUT-015 to OUT-021 and OUT-023 have none. */
export const outcomes: ReadonlyArray<Outcome> = [
  { id: 'OUT-001', route: 'config', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-002', route: 'workspaces', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-003', route: 'workspaces', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-004', route: 'workspaces', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-005', route: 'workspaces', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-024',
    route: 'readiness',
    expected: { readiness: 'ready' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-025',
    route: 'readiness',
    expected: { readiness: 'not-ready' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-006',
    route: 'workspaces',
    expected: { kind: 'signed-out' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-007',
    route: 'workspaces',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-008',
    route: 'workspaces',
    expected: { kind: 'server-problem' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-009',
    route: 'workspaces',
    expected: { kind: 'too-many-requests' },
    lower: at('absent', 'no general API limit before Multica v0.17.0'),
    upper: at(
      'not producible',
      'the API limit needs an operator setting and Redis, which the test server lacks by choice',
    ),
  },
  {
    id: 'OUT-010',
    route: 'workspaces',
    expected: { kind: 'not-allowed' },
    lower: at(
      'not producible',
      'deleting an account needs an emailed code and a request no public source names',
    ),
    upper: at(
      'not producible',
      'deleting an account needs an emailed code and a request no public source names',
    ),
  },
  {
    id: 'OUT-011',
    route: 'workspaces',
    expected: { kind: 'not-allowed' },
    lower: at(
      'not producible',
      'needs ACCESS_ALLOWED_EMAILS, which the test server lacks by choice',
    ),
    upper: at(
      'not producible',
      'needs ACCESS_ALLOWED_EMAILS, which the test server lacks by choice',
    ),
  },
  ...(['OUT-012', 'OUT-013'] as const).map(
    (id): Outcome => ({
      id,
      route: 'workspaces',
      expected: { kind: 'not-allowed' },
      lower: at('not recordable', 'rests on HYP-001'),
      upper: at('not recordable', 'rests on HYP-001'),
    }),
  ),
  {
    id: 'OUT-014',
    route: 'workspaces',
    expected: { kind: 'took-too-long' },
    lower: at('not recordable', 'rests on HYP-011'),
    upper: at('not recordable', 'rests on HYP-011'),
  },
  {
    // Never owed; stored at a bound only if OUT-008's run there gets this 500 instead.
    id: 'OUT-022',
    route: 'workspaces',
    expected: { kind: 'server-problem' },
    lower: at(
      'not recordable',
      'never owed: no setting separates a failed query from the credential checks',
    ),
    upper: at(
      'not recordable',
      'never owed: no setting separates a failed query from the credential checks',
    ),
  },
];

/** How the check compares one header: with the value stored with the exchange, as absent, or with a fixed value. */
export type ComparedHeader = { readonly name: string } & (
  | { readonly expect: 'stored' }
  | { readonly expect: 'absent' }
  | { readonly expect: 'equals'; readonly value: string }
);

/** The compared request headers, HDR-001 to HDR-007. An `absent` header fails the check when the request carries it. */
export const comparedHeaders: ReadonlyArray<ComparedHeader> = [
  { name: 'x-client-platform', expect: 'equals', value: 'mobile' },
  { name: 'x-client-os', expect: 'stored' },
  // HDR-003: absent while the client's list of reply forms is empty, then the value built from it, in full.
  { name: 'x-client-capabilities', expect: 'stored' },
  { name: 'x-workspace-id', expect: 'absent' },
  { name: 'x-workspace-slug', expect: 'absent' },
  { name: 'idempotency-key', expect: 'absent' },
  { name: 'traceparent', expect: 'absent' },
  { name: 'b3', expect: 'absent' },
];
