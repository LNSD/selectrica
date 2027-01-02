// The outcomes and compared headers of adr-004 decision 30, for `GET /api/config`, `GET /api/workspaces`, `GET /readyz`, `GET /api/agents`,
// `GET /api/runtimes` (decision 32), `GET /api/agent-task-snapshot` (decision 33), an agent's activity, runs and owner (decisions 34 to 36), the sign-in routes and the shared failure mapping. This file restates that list for the check; the record is the source, and a change here
// follows a change there.

import type { Failure } from '../../src/client/failure';
import type { ImageProblem } from '../../src/client/image';
import type { Readiness } from '../../src/client/server-check';

export type RouteId =
  | 'config'
  | 'workspaces'
  | 'readiness'
  | 'account'
  | 'send-code'
  | 'verify-code'
  | 'second-step'
  | 'tokens'
  | 'delete-token'
  | 'agents'
  | 'agent'
  | 'runtimes'
  | 'skills'
  | 'skill'
  | 'skill-versions'
  | 'tasks'
  | 'activity'
  | 'runs'
  | 'members'
  | 'autopilots'
  | 'autopilot-allowance'
  | 'squads'
  | 'squad-members'
  | 'autopilot'
  | 'autopilot-runs'
  | 'issue'
  | 'project'
  | 'squad-issues'
  | 'chats'
  | 'chats-working'
  | 'chat-messages'
  | 'chat-read'
  | 'chat-work'
  | 'chat-send'
  | 'chat-start'
  | 'chat-delete'
  | 'chat-stop'
  | 'chat-take-out'
  | 'chat-drafts'
  | 'chat-draft-drop'
  | 'chat-steps'
  | 'chat-rename'
  | 'chat-pin'
  | 'chat-archive'
  | 'file-image'
  | 'file-upload'
  | 'avatar'
  | 'agent-picture';

/** Each route's method and path; `{id}` stands for one path segment the request fills in, `{rest}` for one or more at the end. */
export const routes: Readonly<Record<RouteId, { readonly method: string; readonly path: string }>> =
  {
    config: { method: 'GET', path: '/api/config' },
    workspaces: { method: 'GET', path: '/api/workspaces' },
    readiness: { method: 'GET', path: '/readyz' },
    account: { method: 'GET', path: '/api/me' },
    'send-code': { method: 'POST', path: '/auth/send-code' },
    'verify-code': { method: 'POST', path: '/auth/verify-code' },
    'second-step': { method: 'POST', path: '/auth/two-factor' },
    tokens: { method: 'GET', path: '/api/tokens' },
    'delete-token': { method: 'DELETE', path: '/api/tokens/{id}' },
    agents: { method: 'GET', path: '/api/agents' },
    agent: { method: 'GET', path: '/api/agents/{id}' },
    runtimes: { method: 'GET', path: '/api/runtimes' },
    skills: { method: 'GET', path: '/api/skills' },
    skill: { method: 'GET', path: '/api/skills/{id}' },
    'skill-versions': { method: 'GET', path: '/api/skills/{id}/versions' },
    tasks: { method: 'GET', path: '/api/agent-task-snapshot' },
    activity: { method: 'GET', path: '/api/agent-activity-30d' },
    runs: { method: 'GET', path: '/api/agents/{id}/tasks' },
    members: { method: 'GET', path: '/api/workspaces/{id}/members' },
    autopilots: { method: 'GET', path: '/api/autopilots' },
    'autopilot-allowance': { method: 'GET', path: '/api/autopilots/usage' },
    squads: { method: 'GET', path: '/api/squads' },
    'squad-members': { method: 'GET', path: '/api/squads/{id}/members' },
    autopilot: { method: 'GET', path: '/api/autopilots/{id}' },
    'autopilot-runs': { method: 'GET', path: '/api/autopilots/{id}/runs' },
    issue: { method: 'GET', path: '/api/issues/{id}' },
    project: { method: 'GET', path: '/api/projects/{id}' },
    'squad-issues': { method: 'GET', path: '/api/issues' },
    chats: { method: 'GET', path: '/api/chat/sessions' },
    'chats-working': { method: 'GET', path: '/api/chat/pending-tasks' },
    'chat-messages': { method: 'GET', path: '/api/chat/sessions/{id}/messages/page' },
    'chat-read': { method: 'POST', path: '/api/chat/sessions/{id}/read' },
    'chat-work': { method: 'GET', path: '/api/chat/sessions/{id}/pending-task' },
    'chat-send': { method: 'POST', path: '/api/chat/sessions/{id}/messages' },
    'chat-start': { method: 'POST', path: '/api/chat/sessions' },
    'chat-rename': { method: 'PATCH', path: '/api/chat/sessions/{id}' },
    'chat-pin': { method: 'PATCH', path: '/api/chat/sessions/{id}/pin' },
    'chat-archive': { method: 'PATCH', path: '/api/chat/sessions/{id}/archive' },
    'file-upload': { method: 'POST', path: '/api/upload-file' },
    'file-image': { method: 'GET', path: '/api/attachments/{rest}' },
    'chat-delete': { method: 'DELETE', path: '/api/chat/sessions/{id}' },
    'chat-stop': { method: 'POST', path: '/api/tasks/{id}/cancel' },
    'chat-take-out': { method: 'POST', path: '/api/tasks/{id}/cancel' },
    'chat-drafts': { method: 'GET', path: '/api/chat/sessions/{id}/draft-restores' },
    'chat-draft-drop': { method: 'DELETE', path: '/api/chat/sessions/{rest}' },
    'chat-steps': { method: 'GET', path: '/api/tasks/{id}/messages' },
    avatar: { method: 'GET', path: '/api/avatars/{rest}' },
    'agent-picture': { method: 'GET', path: '/api/agent-avatars/v1/{rest}' },
  };

/** Whether a request path is the route's path, `{id}` matching any one segment and `{rest}` what follows. */
export const onRoute = (path: string, template: string) => {
  const start = template.split('{rest}');
  if (start.length === 2) return path.startsWith(start[0]) && path.length > start[0].length;
  const [before, after] = template.split('{id}');
  if (after === undefined) return path === template;
  const id = path.slice(before?.length ?? 0, path.length - after.length);
  return path.startsWith(before ?? '') && path.endsWith(after) && id !== '' && !id.includes('/');
};

/**
 * What the client must make of the stored reply: the decoded value, the failure kind of decision 11, or for
 * `GET /readyz` the readiness the setup check reads (decision 1), and for an image how its load ends.
 */
export type Expected =
  | { readonly decodes: true }
  /** A page that decodes, and whether it says where the next one starts. */
  | { readonly page: 'more' | 'last' }
  | { readonly kind: Failure['kind'] }
  | { readonly readiness: Readiness }
  | { readonly image: 'loaded' | ImageProblem };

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

const noSecondStep = at('absent', 'two-step verification came with Multica v0.17.3');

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
  // The runtime list (decision 32), to an owner, a plain member and a guest.
  { id: 'OUT-045', route: 'runtimes', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-046', route: 'runtimes', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-047', route: 'runtimes', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-048', route: 'tasks', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-049', route: 'tasks', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-050', route: 'tasks', expected: { decodes: true }, lower: owed, upper: owed },
  // How the agents have been doing (decisions 34 to 36), to an owner, a plain member and a guest.
  { id: 'OUT-051', route: 'activity', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-052', route: 'activity', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-053',
    route: 'activity',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  { id: 'OUT-054', route: 'runs', expected: { page: 'more' }, lower: owed, upper: owed },
  { id: 'OUT-055', route: 'runs', expected: { page: 'last' }, lower: owed, upper: owed },
  { id: 'OUT-056', route: 'runs', expected: { page: 'last' }, lower: owed, upper: owed },
  { id: 'OUT-057', route: 'runs', expected: { kind: 'not-allowed' }, lower: owed, upper: owed },
  { id: 'OUT-058', route: 'members', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-059', route: 'members', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-060', route: 'members', expected: { decodes: true }, lower: owed, upper: owed },
  // A squad and who is in it (decision 37), to an owner, a plain member and, for who is in it, a guest.
  { id: 'OUT-070', route: 'squads', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-071', route: 'squads', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-072', route: 'squad-members', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-073', route: 'squad-members', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-074',
    route: 'squad-members',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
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
  // Workspace logos (adr-019), a route added after decision 30, which therefore lists it here only (adr-006 decision 13).
  // OUT-041: the list with a workspace whose uploaded logo is listed as a signed path. OUT-042: that path, which serves
  // the image. OUT-043: the path with another signature, which the server answers as it does a missing image.
  { id: 'OUT-041', route: 'workspaces', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-042', route: 'avatar', expected: { image: 'loaded' }, lower: owed, upper: owed },
  { id: 'OUT-043', route: 'avatar', expected: { image: 'error status' }, lower: owed, upper: owed },
  // OUT-044: an agent's default picture (adr-020 decision 4), listed here only for the same reason.
  {
    id: 'OUT-044',
    route: 'agent-picture',
    expected: { image: 'loaded' },
    lower: at(
      'absent',
      'first release Multica v0.15.1 (`ad2c3d2f2bed6d0e07b7bb53973fab090d00680e`); the default is an emoji before it',
    ),
    upper: owed,
  },
  // The autopilots, their allowance and the squads that run them, to an owner and a guest, listed here only for the same
  // reason (adr-006 decision 13).
  { id: 'OUT-061', route: 'autopilots', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-062',
    route: 'autopilots',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-063',
    route: 'autopilot-allowance',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-064',
    route: 'autopilot-allowance',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  { id: 'OUT-065', route: 'squads', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-066', route: 'squads', expected: { decodes: true }, lower: owed, upper: owed },
  // The skill list, a route added after decision 30 and listed here only for the same reason, to an owner, a plain
  // member and a guest. OUT-067: the agent of OUT-035 has a skill of its own and one turned off. OUT-068 and OUT-069: the
  // same list to the member of OUT-038, and refused to the guest of OUT-004.
  { id: 'OUT-067', route: 'skills', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-068', route: 'skills', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-069', route: 'skills', expected: { kind: 'not-allowed' }, lower: owed, upper: owed },
  // One skill and its history, listed here for the same reason. OUT-075 and OUT-076: the skill of OUT-067 that is used,
  // which has two files. OUT-077: refused to the guest of OUT-004. OUT-078: a skill that is not there.
  { id: 'OUT-075', route: 'skill', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-076', route: 'skill-versions', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-077', route: 'skill', expected: { kind: 'not-allowed' }, lower: owed, upper: owed },
  { id: 'OUT-078', route: 'skill', expected: { kind: 'not-found' }, lower: owed, upper: owed },
  // One autopilot, its runs, and the issue and project they name, to an owner and a guest, for the same reason.
  { id: 'OUT-079', route: 'autopilot', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-080',
    route: 'autopilot',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  { id: 'OUT-081', route: 'autopilot-runs', expected: { decodes: true }, lower: owed, upper: owed },
  {
    id: 'OUT-082',
    route: 'autopilot-runs',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  { id: 'OUT-083', route: 'issue', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-084', route: 'issue', expected: { kind: 'not-found' }, lower: owed, upper: owed },
  { id: 'OUT-085', route: 'project', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-086', route: 'project', expected: { kind: 'not-found' }, lower: owed, upper: owed },
  // The issues assigned to a squad, the last changed first, a route added after decision 30 and listed here only for the
  // same reason. The squad of OUT-070 has two, the first of which changed last, and its agent has others. OUT-087: to the
  // owner. OUT-088: the same to the member of OUT-038. OUT-089: none to the guest of OUT-004, whose project has neither.
  { id: 'OUT-087', route: 'squad-issues', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-088', route: 'squad-issues', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-089', route: 'squad-issues', expected: { decodes: true }, lower: owed, upper: owed },
  // The person's conversations with agents, routes added after decision 30 and listed here only for the same reason. The
  // owner has one with 52 messages, whose last reply failed, one with none and an archived one. OUT-090: the list, the
  // archived one among them. OUT-091: the newest messages. OUT-092: those before them. OUT-093: read. OUT-094: the list after
  // that. OUT-095: the member of OUT-038 has none. OUT-096 and OUT-097: that member is refused the owner's. OUT-098: one
  // that is not there.
  {
    id: 'OUT-090',
    route: 'chats',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-091',
    route: 'chat-messages',
    expected: { page: 'more' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-092',
    route: 'chat-messages',
    expected: { page: 'last' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-093',
    route: 'chat-read',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-094',
    route: 'chats',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-095',
    route: 'chats',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-096',
    route: 'chat-messages',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-097',
    route: 'chat-read',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-098',
    route: 'chat-messages',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  // A message sent in the conversation with none, routes listed here for the same reason. OUT-099: the agent has nothing to
  // do there. OUT-100: the message is taken. OUT-101: the same request again, which the server answers with the same
  // message. OUT-102: the agent has work. OUT-103: the conversation holds that message once. OUT-104 and OUT-105: the
  // member of OUT-038 is refused. OUT-106: a conversation that is not there. OUT-107: the agent was archived.
  {
    id: 'OUT-099',
    route: 'chat-work',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-100',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-101',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-102',
    route: 'chat-work',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-103',
    route: 'chat-messages',
    expected: { page: 'last' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-104',
    route: 'chat-send',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-105',
    route: 'chat-work',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-106',
    route: 'chat-send',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-107',
    route: 'chat-send',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  // Starting a conversation. OUT-108: made, with no message. OUT-109: the member of OUT-038 is refused an agent private to its owner. OUT-110: an agent
  // that is not there. OUT-111: the one of OUT-108 is deleted. OUT-112: the same again. OUT-113: the agent was archived.
  {
    id: 'OUT-108',
    route: 'chat-start',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-109',
    route: 'chat-start',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-110',
    route: 'chat-start',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-111',
    route: 'chat-delete',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-112',
    route: 'chat-delete',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-113',
    route: 'chat-start',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-114',
    route: 'chat-stop',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-115',
    route: 'chat-stop',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-116',
    route: 'chat-messages',
    expected: { page: 'last' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-117',
    route: 'chat-stop',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-118',
    route: 'chat-messages',
    expected: { page: 'last' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-119',
    route: 'chat-steps',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-120',
    route: 'chat-stop',
    expected: { kind: 'not-allowed' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-121',
    route: 'chat-stop',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  // What the agent did for the reply of OUT-091 that failed. OUT-122: all of it. OUT-123: what came after an entry. OUT-124:
  // the member of OUT-038, from whom the server hides that there is such a task. OUT-125: a task that is not there.
  {
    id: 'OUT-122',
    route: 'chat-steps',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-123',
    route: 'chat-steps',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-124',
    route: 'chat-steps',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-125',
    route: 'chat-steps',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  // Changing a conversation. OUT-126: it has another title. OUT-127: it is pinned. OUT-128: another one is archived. OUT-129:
  // the list after those, the pinned one first. OUT-130: a title of spaces alone. OUT-131 to OUT-133: one that is not there.
  // OUT-134: the agents with the archived ones among them.
  {
    id: 'OUT-126',
    route: 'chat-rename',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-127',
    route: 'chat-pin',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-128',
    route: 'chat-archive',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-129',
    route: 'chats',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-130',
    route: 'chat-rename',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-131',
    route: 'chat-rename',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-132',
    route: 'chat-pin',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-133',
    route: 'chat-archive',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-134',
    route: 'agents',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  // One agent, a route listed here for the same reason, once the agent of OUT-035 has instructions. OUT-135: the list then,
  // which leaves them out since Multica v0.17.3. OUT-136: the agent, to its owner. OUT-137: the same to the member of OUT-038.
  // OUT-138: refused to the guest of OUT-004. OUT-139: an agent that is not there.
  { id: 'OUT-135', route: 'agents', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-136', route: 'agent', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-137', route: 'agent', expected: { decodes: true }, lower: owed, upper: owed },
  { id: 'OUT-138', route: 'agent', expected: { kind: 'not-allowed' }, lower: owed, upper: owed },
  { id: 'OUT-139', route: 'agent', expected: { kind: 'not-found' }, lower: owed, upper: owed },
  // The files of a message of the person: a small image, one large enough for the server to keep a smaller copy of, and a
  // text. OUT-140: the message that holds them. OUT-141: the small image. OUT-142 and OUT-143: the smaller copy of the large
  // one, and it as sent. OUT-144: a file that is not there, which is how the server answers for one the person may not read
  // too. OUT-145: the small image with a sign-in that is not valid.
  {
    id: 'OUT-140',
    route: 'chat-messages',
    expected: { page: 'last' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-141',
    route: 'file-image',
    expected: { image: 'loaded' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-142',
    route: 'file-image',
    expected: { image: 'loaded' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-143',
    route: 'file-image',
    expected: { image: 'loaded' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-144',
    route: 'file-image',
    expected: { image: 'not available' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-145',
    route: 'file-image',
    expected: { image: 'signed out' },
    lower: owed,
    upper: owed,
  },
  // An image sent with a message, in the conversation of OUT-140. OUT-146: it is uploaded for it. OUT-147: a message is
  // taken with it. OUT-148: the same request again, answered with the same message and image. OUT-149: the same ID without
  // the image is refused. OUT-150: another message names it, and is taken without it. OUT-151: a message that is an image
  // alone is refused. OUT-152: one is uploaded for no conversation. OUT-153: a message is taken with it. OUT-154: a
  // conversation that is not there. OUT-155: a file over the limit.
  {
    id: 'OUT-146',
    route: 'file-upload',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-147',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-148',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-149',
    route: 'chat-send',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-150',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-151',
    route: 'chat-send',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-152',
    route: 'file-upload',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-153',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-154',
    route: 'file-upload',
    expected: { kind: 'not-found' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-155',
    route: 'file-upload',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  // Messages sent while the agent answers. OUT-156: steered before its computer has begun, so it waits. OUT-157: what waits
  // then. OUT-158: steered once the computer takes one. OUT-159: the same again. OUT-160: under its ID, but to wait.
  // OUT-161: two that wait, in order. OUT-162: the history, with the steered one and without those. OUT-163: the first is
  // taken out to edit. OUT-164: the same again. OUT-165: the server keeps it as a draft. OUT-166: the phone has it.
  // OUT-167: no draft is left. OUT-168: the other is removed. OUT-169: which leaves no draft. OUT-170: the history has
  // neither. OUT-171: the reply ended without the steered one, which is then answered before one that waits. OUT-172: one
  // whose turn came is no longer taken out.
  {
    id: 'OUT-156',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-157',
    route: 'chat-work',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-158',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-159',
    route: 'chat-send',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-160',
    route: 'chat-send',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-161',
    route: 'chat-work',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-162',
    route: 'chat-messages',
    expected: { page: 'last' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-163',
    route: 'chat-take-out',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-164',
    route: 'chat-take-out',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-165',
    route: 'chat-drafts',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-166',
    route: 'chat-draft-drop',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-167',
    route: 'chat-drafts',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-168',
    route: 'chat-take-out',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-169',
    route: 'chat-drafts',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-170',
    route: 'chat-messages',
    expected: { page: 'last' },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-171',
    route: 'chat-work',
    expected: { decodes: true },
    lower: owed,
    upper: owed,
  },
  {
    id: 'OUT-172',
    route: 'chat-take-out',
    expected: { kind: 'not-accepted' },
    lower: owed,
    upper: owed,
  },
  // An account with two-step verification, on a server with a key for authenticator secrets. OUT-173: the right emailed code
  // gets a challenge and no session. OUT-174: a wrong authenticator code. OUT-175: the right one. OUT-176: the same
  // challenge again, which is over. OUT-177: a recovery code on a new one.
  ...(
    [
      ['OUT-173', 'verify-code', { decodes: true }],
      ['OUT-174', 'second-step', { kind: 'not-accepted' }],
      ['OUT-175', 'second-step', { decodes: true }],
      ['OUT-176', 'second-step', { decodes: true }],
      ['OUT-177', 'second-step', { decodes: true }],
    ] as const
  ).map(([id, route, expected]) => ({ id, route, expected, lower: noSecondStep, upper: owed })),
  // Where agents work. OUT-178: nowhere. OUT-179: in the one conversation a message was just sent in. OUT-180: in none of a
  // member who has no conversation, while another's has work.
  ...['OUT-178', 'OUT-179', 'OUT-180'].map(
    (id): Outcome => ({
      id,
      route: 'chats-working',
      expected: { decodes: true },
      lower: owed,
      upper: owed,
    }),
  ),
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

/**
 * The compared request headers, HDR-001 to HDR-007. An `absent` header fails the check when the request carries it. A
 * logo's request carries none of them (adr-019 decision 1), nor does that of an image of a conversation.
 */
export const comparedHeaders: ReadonlyArray<ComparedHeader> = [
  { name: 'x-client-platform', expect: 'equals', value: 'mobile' },
  { name: 'x-client-os', expect: 'stored' },
  // HDR-003: absent while the client's list of reply forms is empty, then the value built from it, in full.
  { name: 'x-client-capabilities', expect: 'stored' },
  // HDR-004: the stored workspace on each route that reads inside one, absent on every other, the members' included.
  {
    name: 'x-workspace-id',
    expect: 'storedOn',
    routes: [
      'agents',
      'agent',
      'runtimes',
      'skills',
      'skill',
      'skill-versions',
      'tasks',
      'activity',
      'runs',
      'autopilots',
      'autopilot-allowance',
      'squads',
      'squad-members',
      'autopilot',
      'autopilot-runs',
      'issue',
      'project',
      'squad-issues',
      'chats',
      'chats-working',
      'chat-messages',
      'chat-read',
      'chat-work',
      'chat-send',
      'chat-start',
      'chat-delete',
      'chat-stop',
      'chat-take-out',
      'chat-drafts',
      'chat-draft-drop',
      'chat-steps',
      'chat-rename',
      'chat-pin',
      'chat-archive',
      'file-upload',
    ],
  },
  { name: 'x-workspace-slug', expect: 'absent' },
  { name: 'idempotency-key', expect: 'absent' },
  { name: 'traceparent', expect: 'absent' },
  { name: 'b3', expect: 'absent' },
];
