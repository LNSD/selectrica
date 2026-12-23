// The outcomes and compared headers of adr-004 decision 30, for `GET /api/config`, `GET /api/workspaces`, `GET /readyz`, `GET /api/agents`,
// the sign-in routes and the shared failure mapping. This file restates that list for the check; the record is the source, and a change here
// follows a change there.

import type { Failure } from '../../src/client/failure';
import type { Readiness } from '../../src/client/server-check';

export type RouteId =
  | 'config'
  | 'workspaces'
  | 'readiness'
  | 'account'
  | 'send-code'
  | 'verify-code'
  | 'tokens'
  | 'delete-token'
  | 'agents';

/** Each route's method and path; `{id}` stands for one path segment the request fills in. */
export const routes: Readonly<Record<RouteId, { readonly method: string; readonly path: string }>> =
  {
    config: { method: 'GET', path: '/api/config' },
    workspaces: { method: 'GET', path: '/api/workspaces' },
    readiness: { method: 'GET', path: '/readyz' },
    account: { method: 'GET', path: '/api/me' },
    'send-code': { method: 'POST', path: '/auth/send-code' },
    'verify-code': { method: 'POST', path: '/auth/verify-code' },
    tokens: { method: 'GET', path: '/api/tokens' },
    'delete-token': { method: 'DELETE', path: '/api/tokens/{id}' },
    agents: { method: 'GET', path: '/api/agents' },
  };

/** Whether a request path is the route's path, `{id}` matching any one segment. */
export const onRoute = (path: string, template: string) => {
  const [before, after] = template.split('{id}');
  if (after === undefined) return path === template;
  const id = path.slice(before?.length ?? 0, path.length - after.length);
  return path.startsWith(before ?? '') && path.endsWith(after) && id !== '' && !id.includes('/');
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
  // The sign-in routes (adr-014, "Server evidence").
  { id: 'OUT-026', route: 'account', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-027', route: 'account', expected: { kind: 'signed-out' }, lower: owed, upper: owed },
  { id: 'OUT-028', route: 'send-code', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-029',
    route: 'send-code',
    expected: { kind: 'too-many-requests' },
    lower: owed,
    upper: owed,
  },
  { id: 'OUT-030', route: 'verify-code', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-031',
    route: 'verify-code',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  { id: 'OUT-032', route: 'tokens', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-033', route: 'delete-token', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-034',
    route: 'account',
    expected: { decodes: true },
    lower: at(
      'not producible',
      'a renewed session comes only past half its lifetime, which needs AUTH_TOKEN_TTL, a setting the test server lacks by choice',
    ),
    upper: at(
      'not producible',
      'a renewed session comes only past half its lifetime, which needs AUTH_TOKEN_TTL, a setting the test server lacks by choice',
    ),
  },
  // The agent list (decision 31). OUT-035, OUT-037 and OUT-038 rest on setup requests decision 30 names as unknown,
  // so they stay owed with no method; OUT-039 also stands for OUT-015.
  { id: 'OUT-035', route: 'agents', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-036', route: 'agents', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-037', route: 'agents', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-038', route: 'agents', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-039', route: 'agents', expected: { kind: 'not-found' }, lower: owed, upper: owed },
  { id: 'OUT-040', route: 'agents', expected: { kind: 'not-allowed' }, lower: owed, upper: owed },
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

/**
 * How the check compares one header: with the value stored with the exchange, as absent, or with a fixed value.
 * `storedOn` compares with the stored value on the routes it names, and as absent on every other.
 */
export type ComparedHeader = { readonly name: string } & (
  | { readonly expect: 'stored' }
  | { readonly expect: 'storedOn'; readonly routes: ReadonlyArray<RouteId> }
  | { readonly expect: 'absent' }
  | { readonly expect: 'equals'; readonly value: string }
);

/** The compared request headers, HDR-001 to HDR-007. An `absent` header fails the check when the request carries it. */
export const comparedHeaders: ReadonlyArray<ComparedHeader> = [
  { name: 'x-client-platform', expect: 'equals', value: 'mobile' },
  { name: 'x-client-os', expect: 'stored' },
  // HDR-003: absent while the client's list of reply forms is empty, then the value built from it, in full.
  { name: 'x-client-capabilities', expect: 'stored' },
  // HDR-004: the stored workspace on `GET /api/agents`, absent on every other route.
  { name: 'x-workspace-id', expect: 'storedOn', routes: ['agents'] },
  { name: 'x-workspace-slug', expect: 'absent' },
  { name: 'idempotency-key', expect: 'absent' },
  { name: 'traceparent', expect: 'absent' },
  { name: 'b3', expect: 'absent' },
];
