// Records the exchanges of adr-004 decision 30 at both bounds and stores them as fixtures. It needs a container
// runtime and is started by hand: `just record-exchanges`. Each request is built by the app's own client code;
// setting up the test account is a use of the sign-in routes, not a claim on them (adr-006 decision 23).
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { Effect, Exit, Layer, Option, Redacted } from 'effect';
import { FetchHttpClient } from 'effect/http';
import { describe, it } from 'vitest';
import releases from '../../multica-releases.json' with { type: 'json' };
import { readActivity } from '../../src/client/agent-activity';
import { AgentId, readAgent, readAgents, readAgentsWithArchived } from '../../src/client/agents';
import {
  AutopilotId,
  readAllowance,
  readAutopilot,
  readAutopilotRuns,
  readAutopilots,
} from '../../src/client/autopilots';
import {
  archiveChat,
  type ChatCursor,
  ChatId,
  createChat,
  deleteChat,
  dropDraftRestore,
  markChatRead,
  pinChat,
  readChatMessages,
  readChats,
  readChatWork,
  readDraftRestores,
  readWorkingChats,
  renameChat,
  sendChatMessage,
  stopChatWork,
  takeOutQueued,
  uploadChatImage,
} from '../../src/client/chats';
import { readRuntimes } from '../../src/client/computers';
import { FileId } from '../../src/client/files';
import { type ImageClient, overFetch } from '../../src/client/image';
import { IssueId, readIssue, readSquadIssues } from '../../src/client/issues';
import { readMembers } from '../../src/client/members';
import { parameters } from '../../src/client/parameters';
import { ProjectId, readProject } from '../../src/client/projects';
import { readRuns } from '../../src/client/runs';
import type { ClientServices } from '../../src/client/services';
import { passSecondStep, type SecondStepMethod, verifyCode } from '../../src/client/sign-in';
import { readSkill, readSkills, readSkillVersions, SkillId } from '../../src/client/skills';
import { readSquadMembers, readSquads, SquadId } from '../../src/client/squads';
import { readTaskMessages, readWrittenText } from '../../src/client/task-messages';
import { readTasks, TaskId } from '../../src/client/tasks';
import {
  clientServices,
  credentialFrom,
  credentialHere,
  onServerHere,
} from '../../src/client/test-transport';
import { deleteToken, TokenId } from '../../src/client/tokens';
import {
  calls,
  fileImage,
  logoAt,
  pictureAt,
  recordedCode,
  recordedEmail,
  recordedImage,
  recordedMessage,
} from '../exchanges/calls';
import { nextPageHeader } from '../exchanges/check';
import { type CredentialKind, type Exchange, isImage } from '../exchanges/exchange';
import { comparedHeaders, outcomes, type RouteId } from '../exchanges/outcomes';
import {
  type BoundServer,
  fresh,
  get,
  makeToken,
  makeWorkspace,
  post,
  sendFiles,
  setLogo,
  signInAccount,
  signInAs,
  startServer,
} from './server';

const os = 'android';
const settings =
  'adr-006 decision 22: DATABASE_URL set, APP_ENV=test, DO_NOT_TRACK=1, MULTICA_DEV_VERIFICATION_CODE set, no JWT_SECRET, no email service, PORT unset';
const timeout = 600_000;

type Wire = { request: Request; response: Response; body: string };
type Captured = Wire & { decoded: boolean };
type Credentials = typeof CredentialKind.Type;

/** Sends the client's own call for a route with the given credential, and captures the last exchange on the wire. */
const send = (url: string, route: RouteId, token: string | undefined) => {
  const call = calls[route];
  if (typeof call === 'function') throw new Error(`${route} is sent inside a workspace`);
  return sendCall(url, call, token);
};

/** Sends one of the client's calls with the given credential, and captures the last exchange on the wire. */
const sendCall = async (
  url: string,
  call: Effect.Effect<unknown, unknown, ClientServices | ImageClient>,
  token: string | undefined,
): Promise<Captured> => {
  let last: Wire | undefined;
  const capturing: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const response = await fetch(request.clone());
    const body = Buffer.from(await response.clone().arrayBuffer());
    const encoding = isImage(response.headers.get('content-type') ?? '') ? 'base64' : 'utf8';
    last = { request, response, body: body.toString(encoding) };
    return response;
  };
  const http = FetchHttpClient.layer.pipe(
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, capturing)),
    Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { redirect: 'manual' })),
  );
  const credential = credentialFrom(
    Effect.succeed(token === undefined ? Option.none() : Option.some(Redacted.make(token))),
  );
  const exit = await Effect.runPromiseExit(
    Effect.provide(
      call,
      Layer.merge(clientServices(http, { url, credential, os }), overFetch(capturing)),
    ),
  );
  if (last === undefined) throw new Error('the client sent no request');
  // Whether the client decoded the reply, for a row whose criterion is that it decodes.
  return { ...last, decoded: Exit.isSuccess(exit) };
};

/** Step 6 of OUT-004's method in adr-004 decision 30: the owner invites an address to its workspace. */
const invite = (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  invitation: {
    readonly email: string;
    readonly role: 'guest' | 'member';
    readonly project_ids?: ReadonlyArray<string>;
  },
) => post(server.url, `/api/workspaces/${workspace}/members`, invitation, ownerToken);

/** Steps 7 and 8 of OUT-004's method: the invited account finds its invitation to the workspace and accepts it. */
const accept = async (server: BoundServer, workspace: string, token: string) => {
  const pending = (await get(server.url, '/api/invitations', token)) as Array<{
    id: string;
    workspace_id: string;
  }>;
  const invitation = pending.find(({ workspace_id }) => workspace_id === workspace);
  if (invitation === undefined)
    throw new Error('the account has no pending invitation to the workspace');
  await post(server.url, `/api/invitations/${invitation.id}/accept`, {}, token);
};

/**
 * Steps 5 to 8 of OUT-004's method: the owner makes a project in its workspace and invites a fresh address as a
 * guest of it; a second account signs in at that address and accepts. Returns the guest's sign-in token and the
 * project.
 */
const makeGuest = async (server: BoundServer, workspace: string, ownerToken: string) => {
  const project = await post(
    server.url,
    '/api/projects',
    { title: 'Recording project' },
    ownerToken,
    { 'x-workspace-id': workspace },
  );
  const id = String(project.id);
  const email = `guest-${fresh()}@example.test`;
  await invite(server, workspace, ownerToken, { email, role: 'guest', project_ids: [id] });
  const token = await signInAs(server, email);
  await accept(server, workspace, token);
  return { token, project: id };
};

/**
 * The setup of OUT-035 in adr-004 decision 30: the owner registers a runtime, which the server then holds online and
 * private to the owner, and at once makes an agent on it that is shared with the workspace. No daemon runs, so
 * nothing takes the agent's work. Returns the agent's ID.
 */
const makeAgent = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  name = 'Recording agent',
  visibility: 'workspace' | 'private' = 'workspace',
) => {
  const registered = await post(
    server.url,
    '/api/daemon/register',
    {
      workspace_id: workspace,
      daemon_id: `recording-${fresh()}`,
      device_name: 'recording',
      runtimes: [{ name: 'Recording runtime', type: 'claude', status: 'online' }],
    },
    ownerToken,
  );
  const [runtime] = registered.runtimes as Array<{ id: string }>;
  if (runtime === undefined) throw new Error('the server registered no runtime');
  const agent = await post(
    server.url,
    '/api/agents',
    { name, runtime_id: runtime.id, visibility },
    ownerToken,
    { 'x-workspace-id': workspace },
  );
  return String(agent.id);
};

/** The setup of OUT-135: the owner writes an agent's instructions. */
const instruct = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  agent: string,
  instructions: string,
) => {
  const written = await fetch(`${server.url}/api/agents/${agent}`, {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
      'x-workspace-id': workspace,
    },
    body: JSON.stringify({ instructions }),
  });
  if (!written.ok) throw new Error(`write instructions: ${written.status} ${await written.text()}`);
};

/**
 * The setup of OUT-045 in adr-004 decision 32: the owner registers a computer with two tools, which are private to the
 * owner, and shares the first with the workspace. Returns the runtimes' IDs, the shared one first.
 */
const makeComputer = async (server: BoundServer, workspace: string, ownerToken: string) => {
  const registered = await post(
    server.url,
    '/api/daemon/register',
    {
      workspace_id: workspace,
      daemon_id: `recording-${fresh()}`,
      device_name: 'recording-host',
      cli_version: '0.17.3',
      runtimes: [
        {
          name: 'Claude (recording-host)',
          type: 'claude',
          version: '2.1.340 (Claude Code)',
          status: 'online',
        },
        {
          name: 'Codex (recording-host)',
          type: 'codex',
          version: 'codex-cli 0.180.0',
          status: 'online',
        },
      ],
    },
    ownerToken,
  );
  const ids = (registered.runtimes as Array<{ id: string }>).map(({ id }) => id);
  const shared = await fetch(`${server.url}/api/runtimes/${ids[0]}`, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
      'x-workspace-id': workspace,
    },
    body: JSON.stringify({ visibility: 'public' }),
  });
  if (!shared.ok) throw new Error(`share a runtime: ${shared.status} ${await shared.text()}`);
  return ids;
};

/**
 * The setup of OUT-070 in adr-004 decision 37: the owner makes a squad that the agent leads, writes its instructions,
 * and adds a person with a role. Returns the squad's ID.
 */
const makeSquad = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  { agent, person }: { readonly agent: string; readonly person: string },
) => {
  const inside = { 'x-workspace-id': workspace };
  const squad = await post(
    server.url,
    '/api/squads',
    { name: 'Review squad', description: 'What it is for', leader_id: agent },
    ownerToken,
    inside,
  );
  const id = String(squad.id);
  const written = await fetch(`${server.url}/api/squads/${id}`, {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
      ...inside,
    },
    body: JSON.stringify({ instructions: 'How it works' }),
  });
  if (!written.ok)
    throw new Error(`write the instructions: ${written.status} ${await written.text()}`);
  await post(
    server.url,
    `/api/squads/${id}/members`,
    { member_type: 'member', member_id: person, role: 'Reviewer' },
    ownerToken,
    inside,
  );
  return id;
};

/**
 * The setup of OUT-087: the owner gives the squad two issues, still parked so that none of them starts work, then changes
 * the first. Returns the keys of both, the last changed first.
 */
const makeSquadIssues = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  squad: string,
) => {
  const inside = { 'x-workspace-id': workspace };
  const make = (title: string) =>
    post(
      server.url,
      '/api/issues',
      { title, status: 'backlog', assignee_type: 'squad', assignee_id: squad },
      ownerToken,
      inside,
    );
  const first = await make('First squad issue');
  const second = await make('Second squad issue');
  const changed = await fetch(`${server.url}/api/issues/${first.id}`, {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
      ...inside,
    },
    body: JSON.stringify({ title: 'First squad issue, changed' }),
  });
  if (!changed.ok) throw new Error(`change an issue: ${changed.status} ${await changed.text()}`);
  return [String(first.identifier), String(second.identifier)];
};

/**
 * The setup of OUT-048 in adr-004 decision 33: the owner makes a private project and assigns the agent an issue in it,
 * after the one of OUT-037, whose task the agent's runtime takes and starts. Returns the issue of the private project.
 */
const makeWork = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  { agent, runtime }: { readonly agent: string; readonly runtime: string },
) => {
  const inside = { 'x-workspace-id': workspace };
  const project = await post(
    server.url,
    '/api/projects',
    { title: 'Private project', visibility: 'private' },
    ownerToken,
    inside,
  );
  const issue = await post(
    server.url,
    '/api/issues',
    {
      title: 'Private issue',
      project_id: project.id,
      assignee_type: 'agent',
      assignee_id: agent,
    },
    ownerToken,
    inside,
  );
  const claimed = await post(
    server.url,
    `/api/daemon/runtimes/${runtime}/tasks/claim`,
    {},
    ownerToken,
  );
  const { id } = claimed.task as { id: string };
  await post(server.url, `/api/daemon/tasks/${id}/start`, {}, ownerToken);
  return String(issue.id);
};

/**
 * The setup of OUT-051 in adr-004 decision 34, after `makeWork`: the task that runs fails, the one on the private issue
 * is taken and completed, and one that a comment asked for is cancelled while it waits.
 */
const endWork = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  work: {
    readonly agent: string;
    readonly runtime: string;
    readonly running: string;
    readonly issue: string;
  },
) => {
  const daemon = (path: string, body: object = {}) =>
    post(server.url, `/api/daemon/${path}`, body, ownerToken);
  await daemon(`tasks/${work.running}/fail`, {
    error: 'the raw text of an error',
    failure_reason: 'agent_error.provider_quota_limit',
  });
  const claimed = await daemon(`runtimes/${work.runtime}/tasks/claim`);
  const { id } = claimed.task as { id: string };
  await daemon(`tasks/${id}/start`);
  await daemon(`tasks/${id}/complete`, { output: 'Done' });
  const inside = { 'x-workspace-id': workspace };
  await post(
    server.url,
    `/api/issues/${work.issue}/comments`,
    { content: `[@Recording agent](mention://agent/${work.agent}) please look again` },
    ownerToken,
    inside,
  );
  const tasks = (await get(
    server.url,
    `/api/agents/${work.agent}/tasks`,
    ownerToken,
    inside,
  )) as Array<{
    id: string;
    status: string;
  }>;
  for (const task of tasks.filter(({ status }) => status === 'queued'))
    await post(server.url, `/api/tasks/${task.id}/cancel`, {}, ownerToken, inside);
};

/**
 * The setup of OUT-061: the owner makes a squad the agent leads and two autopilots, one the squad runs every day and one
 * the agent runs, which has run once and made an issue. Returns their IDs.
 */
const makeAutopilots = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  agent: string,
) => {
  const make = (path: string, body: object) =>
    post(server.url, path, body, ownerToken, { 'x-workspace-id': workspace });
  const squad = await make('/api/squads', { name: 'Recording squad', leader_id: agent });
  const daily = await make('/api/autopilots', {
    title: 'Daily recording',
    assignee_type: 'squad',
    assignee_id: squad.id,
    execution_mode: 'create_issue',
  });
  await make(`/api/autopilots/${daily.id}/triggers`, {
    kind: 'schedule',
    cron_expression: '0 9 * * *',
    timezone: 'UTC',
  });
  const once = await make('/api/autopilots', {
    title: 'Recording on request',
    assignee_id: agent,
    execution_mode: 'create_issue',
  });
  await make(`/api/autopilots/${once.id}/trigger`, {});
  return { squad: String(squad.id), daily: String(daily.id), once: String(once.id) };
};

/**
 * The setup of OUT-067: the owner makes two skills, one of them as if imported, gives both to the agent and turns the
 * second off. Returns their IDs.
 */
const makeSkills = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  agent: string,
) => {
  const inside = { 'x-workspace-id': workspace };
  const make = async (skill: object) =>
    String((await post(server.url, '/api/skills', skill, ownerToken, inside)).id);
  const used = await make({
    name: 'recording-review',
    description: 'Review a change before it merges',
    content: '# Review\nRead [the guide](references/guide.md) first.',
    files: [
      { path: 'references/guide.md', content: '# Guide' },
      { path: 'scripts/check.sh', content: 'exit 0' },
    ],
    config: { origin: { type: 'github', source_url: 'https://github.com/example/skills' } },
  });
  const off = await make({ name: 'recording-triage', description: '', content: '# Triage' });
  await post(
    server.url,
    `/api/agents/${agent}/skills/add`,
    { skill_ids: [used, off] },
    ownerToken,
    inside,
  );
  const turned = await fetch(`${server.url}/api/agents/${agent}/skills/${off}/enabled`, {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
      ...inside,
    },
    body: JSON.stringify({ enabled: false }),
  });
  if (!turned.ok) throw new Error(`turn a skill off: ${turned.status} ${await turned.text()}`);
  return { used, off };
};

/**
 * The setup of OUT-079, after `makeAutopilots`: the daily autopilot gets a prompt, a webhook and a private project.
 * Returns the project's ID.
 */
const fillAutopilot = async (
  server: BoundServer,
  workspace: string,
  ownerToken: string,
  autopilot: string,
) => {
  const inside = { 'x-workspace-id': workspace };
  const project = await post(
    server.url,
    '/api/projects',
    { title: 'Autopilot project', visibility: 'private' },
    ownerToken,
    inside,
  );
  const changed = await fetch(`${server.url}/api/autopilots/${autopilot}`, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
      ...inside,
    },
    body: JSON.stringify({ description: 'Record the day.', project_id: project.id }),
  });
  if (!changed.ok)
    throw new Error(`change an autopilot: ${changed.status} ${await changed.text()}`);
  await post(
    server.url,
    `/api/autopilots/${autopilot}/triggers`,
    { kind: 'webhook' },
    ownerToken,
    inside,
  );
  return String(project.id);
};

/** The setup of OUT-090: the owner's three conversations with an agent that has no other work. Returns the IDs of two, and
 * the agent's. */
const makeChats = async (server: BoundServer, workspace: string, ownerToken: string) => {
  const inside = { 'x-workspace-id': workspace };
  const agent = await makeAgent(server, workspace, ownerToken, 'Talking agent');
  const agents = (await get(server.url, '/api/agents', ownerToken, inside)) as Array<{
    id: string;
    runtime_id: string;
  }>;
  const runtime = agents.find(({ id }) => id === agent)?.runtime_id;
  const daemon = (path: string, body: object = {}) =>
    post(server.url, `/api/daemon/${path}`, body, ownerToken);
  const make = async (title: string) =>
    String(
      (await post(server.url, '/api/chat/sessions', { agent_id: agent, title }, ownerToken, inside))
        .id,
    );
  const say = async (chat: string, content: string) => {
    await post(server.url, `/api/chat/sessions/${chat}/messages`, { content }, ownerToken, inside);
    const { task } = await daemon(`runtimes/${runtime}/tasks/claim`);
    const { id } = task as { id: string };
    await daemon(`tasks/${id}/start`);
    return id;
  };
  const long = await make('Long recording');
  for (let n = 1; n <= 25; n += 1)
    await daemon(`tasks/${await say(long, `Question ${n}`)}/complete`, { output: `Answer ${n}` });
  const failed = await say(long, 'Question 26');
  // Two uses of a tool, the first with a result, then the error that ended it.
  await daemon(`tasks/${failed}/messages`, {
    messages: [
      { seq: 1, type: 'thinking', content: 'Which tests are there?' },
      { seq: 2, type: 'text', content: 'Reading the tests.' },
      { seq: 3, type: 'tool_use', call_id: 'c1', tool: 'Bash', input: { command: 'ls test' } },
      {
        seq: 4,
        type: 'tool_result',
        call_id: 'c1',
        tool: 'Bash',
        output: 'one.test.ts',
        output_truncated: false,
      },
      { seq: 5, type: 'tool_use', tool: 'Read', input: { file_path: 'test/one.test.ts' } },
      { seq: 6, type: 'error', content: 'the provider refused' },
    ],
  });
  await daemon(`tasks/${failed}/fail`, {
    error: 'the raw text of an error',
    failure_reason: 'agent_error.provider_quota_limit',
  });
  const empty = await make('Empty recording');
  const archived = await make('Archived recording');
  const changed = await fetch(`${server.url}/api/chat/sessions/${archived}/archive`, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
      ...inside,
    },
    body: JSON.stringify({ archived: true }),
  });
  if (!changed.ok)
    throw new Error(`archive a conversation: ${changed.status} ${await changed.text()}`);
  return { long, empty, talker: agent, talkerRuntime: runtime, failed };
};

/** The reply's entry for the agent, when the client decoded the reply. */
const agentEntry = (captured: Captured, agent: string) =>
  captured.response.status === 200 && captured.decoded
    ? (JSON.parse(captured.body) as Array<Record<string, unknown>>).find(({ id }) => id === agent)
    : undefined;

/**
 * The criterion of OUT-004: the owner's workspace is listed with `context` null, `repos` empty and `settings` empty.
 * An owner's fresh workspace also has `context` null and `repos` empty; only the narrowed `settings` tells a guest's
 * entry apart.
 */
const isGuestEntry = (captured: Captured, workspace: string) => {
  if (captured.response.status !== 200) return false;
  const entries = JSON.parse(captured.body) as Array<{
    id: string;
    context: unknown;
    repos: unknown;
    settings: unknown;
  }>;
  const entry = entries.find(({ id }) => id === workspace);
  return (
    entry !== undefined &&
    entry.context === null &&
    Array.isArray(entry.repos) &&
    entry.repos.length === 0 &&
    typeof entry.settings === 'object' &&
    entry.settings !== null &&
    Object.keys(entry.settings).length === 0
  );
};

const ids = (captured: Captured) =>
  captured.response.status === 200
    ? (JSON.parse(captured.body) as Array<{ id: string }>).map(({ id }) => id)
    : [];

const toExchange = (
  outcome: string,
  release: Exchange['release'],
  server: BoundServer,
  captured: Captured,
  credential: Credentials,
  action: string | undefined,
  workspace: string | undefined,
  withSettings = settings,
): Exchange => {
  const url = new URL(captured.request.url);
  const headers = Object.fromEntries(
    comparedHeaders.flatMap(({ name }) => {
      const value = captured.request.headers.get(name);
      return value === null ? [] : [[name, value]];
    }),
  );
  const next = captured.response.headers.get(nextPageHeader);
  return {
    outcome,
    release,
    server: { image: server.digest, settings: withSettings },
    recordedAt: new Date().toISOString(),
    inputs: {
      os,
      credential,
      ...(action ? { action } : {}),
      ...(workspace ? { workspace } : {}),
    },
    request: {
      method: captured.request.method,
      path: url.pathname,
      query: url.search.replace(/^\?/, ''),
      headers,
    },
    response: {
      status: captured.response.status,
      contentType: captured.response.headers.get('content-type') ?? '',
      ...(next === null ? {} : { next }),
      // A reply with no body, such as a 204, is stored as null.
      body: redact(bodyOf(captured)),
    },
  };
};

/** The body to store: JSON as its value, any other text and an image's Base64 as they are, and an empty one as null. */
const bodyOf = ({ body, response }: Captured): unknown => {
  if (body === '') return null;
  return response.headers.get('content-type')?.startsWith('application/json')
    ? JSON.parse(body)
    : body;
};

/**
 * The reply as recorded, with credentials and personal data replaced (adr-006 decision 4): a session, a token or its
 * prefix, the challenge of a second step, a webhook's token and address, and an email address. Everything else is kept as the server sent it.
 */
const redact = (value: unknown): unknown => {
  if (typeof value === 'string')
    return value
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, 'recorded-session')
      .replace(/mul_[A-Za-z0-9]+/g, 'mul_')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, 'account at the test server');
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        /^webhook_(token|path|url)$/.test(key) && inner !== null
          ? 'recorded-webhook'
          : key === 'challenge'
            ? 'recorded-challenge'
            : redact(inner),
      ]),
    );
  return value;
};

describe.each([releases.lower, releases.upper])('recording at $tag', (release) => {
  it(
    'records every outcome it can produce',
    async () => {
      const server = await startServer(release);
      const directory = new URL(`../exchanges/fixtures/${release.tag}/`, import.meta.url);
      await mkdir(directory, { recursive: true });
      const held: Array<string> = [];
      const stored = new Set<string>();
      const store = async (
        outcome: string,
        captured: Captured,
        credential: Credentials,
        action?: string,
        workspace?: string,
      ) => {
        stored.add(outcome);
        await writeFile(
          new URL(`${outcome}.json`, directory),
          `${JSON.stringify(toExchange(outcome, release, server, captured, credential, action, workspace), null, 2)}\n`,
        );
      };
      /** Stores the exchange only when the reply shows the outcome, by the row's criterion. */
      const record = async (
        outcome: string,
        captured: Captured,
        credential: Credentials,
        holds: boolean,
        action?: string,
        workspace?: string,
      ) => {
        if (holds) await store(outcome, captured, credential, action, workspace);
        else held.push(`${outcome}: got ${captured.response.status} ${captured.body}`);
      };

      try {
        const signIn = await signInAccount(server, 'recorder');

        const config = await send(server.url, 'config', undefined);
        await record('OUT-001', config, 'none', config.response.status === 200 && config.decoded);

        const ready = await send(server.url, 'readiness', undefined);
        await record(
          'OUT-024',
          ready,
          'none',
          ready.response.status === 200 && JSON.parse(ready.body).status === 'ok',
        );

        const empty = await send(server.url, 'workspaces', signIn);
        await record(
          'OUT-003',
          empty,
          'sign-in token',
          empty.response.status === 200 && ids(empty).length === 0,
        );

        const first = await makeWorkspace(server.url, 'Recording workspace', 'rec', signIn);
        const token = await makeToken(server.url, 'recording', {}, signIn);
        const list = await send(server.url, 'workspaces', token);
        await record('OUT-002', list, 'mul_ token', ids(list).includes(first));

        const second = await makeWorkspace(server.url, 'Second recording workspace', 'rec', signIn);
        const bound = await makeToken(server.url, 'recording', { workspace_id: first }, signIn);
        const narrowed = await send(server.url, 'workspaces', bound);
        await record(
          'OUT-005',
          narrowed,
          'mul_ token',
          ids(narrowed).length === 1 && ids(narrowed)[0] === first,
          "a mul_ token made with workspace_id of the first of the account's two workspaces",
        );

        const logo = await setLogo(server.url, first, [0, 120, 90], signIn);
        const withLogo = await send(server.url, 'workspaces', token);
        await record(
          'OUT-041',
          withLogo,
          'mul_ token',
          withLogo.response.status === 200 && withLogo.body.includes('/api/avatars/'),
          'the first workspace has an uploaded PNG as its logo',
        );
        const image = await sendCall(server.url, logoAt(logo), token);
        await record(
          'OUT-042',
          image,
          'none',
          image.response.status === 200 &&
            isImage(image.response.headers.get('content-type') ?? ''),
          'the logo of OUT-041, at the address its list gave',
        );
        const forged = logo.replace(/(\/api\/avatars\/)[^/]+/, '$1another-signature');
        const unsigned = await sendCall(server.url, logoAt(forged), token);
        await record(
          'OUT-043',
          unsigned,
          'none',
          unsigned.response.status === 404,
          'the address of OUT-042 with another signature',
        );

        let guest: Awaited<ReturnType<typeof makeGuest>> | undefined;
        // A failed guest setup is held, not thrown, so the outcomes after it are still recorded.
        try {
          guest = await makeGuest(server, first, signIn);
          const guestList = await send(server.url, 'workspaces', guest.token);
          await record(
            'OUT-004',
            guestList,
            'sign-in token',
            isGuestEntry(guestList, first),
            'a second account, invited as a guest of the first workspace with one of its projects, that accepted',
          );
        } catch (error) {
          held.push(`OUT-004: the guest setup failed: ${String(error)}`);
        }

        const refused = await send(
          server.url,
          'workspaces',
          `mul_${randomBytes(20).toString('hex')}`,
        );
        await record(
          'OUT-006',
          refused,
          'invalid mul_ token',
          refused.response.status === 401 && refused.body.includes('invalid token'),
        );

        const mcp = await makeToken(server.url, 'recording', { scopes: ['mcp:read'] }, signIn);
        const scoped = await send(server.url, 'workspaces', mcp);
        await record(
          'OUT-007',
          scoped,
          'mul_ token',
          scoped.response.status === 403 &&
            scoped.body.includes('token scope does not allow REST API access') &&
            !('code' in JSON.parse(scoped.body)),
          'a mul_ token made with scopes ["mcp:read"]',
        );

        // The sign-in routes (adr-014, "Server evidence"), each through the client's own call.
        const sent = await send(server.url, 'send-code', undefined);
        await record('OUT-028', sent, 'none', sent.response.status === 200 && sent.decoded);
        const again = await send(server.url, 'send-code', undefined);
        await record(
          'OUT-029',
          again,
          'none',
          again.response.status === 429,
          'a second code asked for the same email at once',
        );
        const wrong = await send(server.url, 'verify-code', undefined);
        await record(
          'OUT-031',
          wrong,
          'none',
          server.code !== recordedCode && wrong.response.status === 400,
          'a code that is not the one the server generated',
        );
        const verified = await sendCall(
          server.url,
          onServerHere((here) => verifyCode(here, recordedEmail, server.code)),
          undefined,
        );
        await record(
          'OUT-030',
          verified,
          'none',
          verified.response.status === 200 && verified.decoded,
          'the code the server generated for the run',
        );
        const account = await send(server.url, 'account', signIn);
        await record(
          'OUT-026',
          account,
          'sign-in token',
          account.response.status === 200 && account.decoded,
        );
        const unknown = await send(server.url, 'account', `mul_${randomBytes(20).toString('hex')}`);
        await record(
          'OUT-027',
          unknown,
          'invalid mul_ token',
          unknown.response.status === 401 && unknown.body.includes('invalid token'),
        );
        const pasted = await makeToken(server.url, 'withdrawal', {}, signIn);
        const tokens = await send(server.url, 'tokens', pasted);
        await record(
          'OUT-032',
          tokens,
          'mul_ token',
          tokens.response.status === 200 && tokens.decoded,
        );
        const own = (JSON.parse(tokens.body) as Array<{ id: string; token_prefix: string }>).filter(
          ({ token_prefix }) => pasted.startsWith(token_prefix),
        );
        const [only] = own;
        if (own.length === 1 && only !== undefined) {
          const withdrawn = await sendCall(
            server.url,
            Effect.flatMap(credentialHere(pasted), (credential) =>
              deleteToken(credential, TokenId.make(only.id)),
            ),
            pasted,
          );
          await record(
            'OUT-033',
            withdrawn,
            'mul_ token',
            withdrawn.response.status === 204 && withdrawn.decoded,
            'the one token of the list whose prefix the pasted token starts with',
          );
        } else held.push(`OUT-033: ${own.length} tokens match the prefix`);

        // The agent list (adr-004 decision 31), each request through the client's own call.
        const noAgents = await sendCall(server.url, readAgents(first), signIn);
        await record(
          'OUT-036',
          noAgents,
          'sign-in token',
          noAgents.response.status === 200 && ids(noAgents).length === 0,
          undefined,
          first,
        );
        const outsiderEmail = `outsider-${fresh()}@example.test`;
        const outsider = await signInAs(server, outsiderEmail);
        const notMember = await sendCall(server.url, readAgents(first), outsider);
        await record(
          'OUT-039',
          notMember,
          'sign-in token',
          notMember.response.status === 404 && notMember.body.includes('workspace not found'),
          "a second account, not a member, names the first account's workspace",
          first,
        );
        // As for the guest above, a failed setup is held.
        try {
          const agent = await makeAgent(server, first, signIn);
          const owned = await sendCall(server.url, readAgents(first), signIn);
          await record(
            'OUT-035',
            owned,
            'sign-in token',
            agentEntry(owned, agent)?.status === 'idle',
            'an agent the owner made while its runtime was online',
            first,
          );
          // Only a server that has the route lists it, so an emoji here is an older one.
          const picture = String(agentEntry(owned, agent)?.avatar_url);
          if (picture.startsWith('/api/agent-avatars/')) {
            const drawn = await sendCall(server.url, pictureAt(picture), signIn);
            await record(
              'OUT-044',
              drawn,
              'none',
              drawn.response.status === 200 &&
                isImage(drawn.response.headers.get('content-type') ?? ''),
              'the default picture of the agent of OUT-035, at the address its list gave',
            );
          }

          // The outsider becomes the member: the server limits the codes it sends, and one more account passes that.
          await invite(server, first, signIn, { email: outsiderEmail, role: 'member' });
          await accept(server, first, outsider);
          const shared = await sendCall(server.url, readAgents(first), outsider);
          await record(
            'OUT-038',
            shared,
            'sign-in token',
            ['online', 'unstable', 'offline'].includes(
              String(agentEntry(shared, agent)?.runtime_availability),
            ),
            "a second account, a plain member, lists an agent shared with the workspace on the owner's private runtime",
            first,
          );

          if (guest === undefined) throw new Error('there is no guest to list the agents');
          await post(
            server.url,
            '/api/issues',
            {
              title: 'Recording issue',
              project_id: guest.project,
              assignee_type: 'agent',
              assignee_id: agent,
            },
            signIn,
            { 'x-workspace-id': first },
          );
          const met = await sendCall(server.url, readAgents(first), guest.token);
          const reduced = agentEntry(met, agent);
          await record(
            'OUT-037',
            met,
            'sign-in token',
            reduced?.status === '' &&
              reduced.created_at === '' &&
              reduced.updated_at === '' &&
              reduced.owner_id === null,
            "the guest of OUT-004, after an agent was assigned to an issue in the guest's project",
            first,
          );

          // The runtime list (adr-004 decision 32).
          const [open, hidden] = await makeComputer(server, first, signIn);
          const all = await sendCall(server.url, readRuntimes(first), signIn);
          const entries = JSON.parse(all.body) as Array<{
            id: string;
            daemon_id: string;
            metadata: Record<string, unknown>;
          }>;
          const tools = entries.filter(({ id }) => id === open || id === hidden);
          await record(
            'OUT-045',
            all,
            'sign-in token',
            all.decoded &&
              tools.length === 2 &&
              new Set(tools.map(({ daemon_id }) => daemon_id)).size === 1 &&
              tools.every(
                ({ metadata }) =>
                  typeof metadata.version === 'string' && typeof metadata.cli_version === 'string',
              ) &&
              ids(all).includes(String(agentEntry(owned, agent)?.runtime_id)),
            'a computer with two tools, one shared with the workspace, beside the runtime of the agent of OUT-035',
            first,
          );
          const visible = await sendCall(server.url, readRuntimes(first), outsider);
          await record(
            'OUT-046',
            visible,
            'sign-in token',
            visible.decoded && ids(visible).length === 1 && ids(visible)[0] === open,
            'the member of OUT-038, to whom the owner shows one tool of three',
            first,
          );
          const none = await sendCall(server.url, readRuntimes(first), guest.token);
          await record(
            'OUT-047',
            none,
            'sign-in token',
            none.response.status === 200 && none.decoded && ids(none).length === 0,
            'the guest of OUT-004, while the workspace has the runtimes of OUT-045',
            first,
          );

          // The task snapshot (adr-004 decision 33).
          const hiddenIssue = await makeWork(server, first, signIn, {
            agent,
            runtime: String(agentEntry(owned, agent)?.runtime_id),
          });
          type Entry = Record<string, unknown>;
          const work = await sendCall(server.url, readTasks(first), signIn);
          const tasks = JSON.parse(work.body) as Array<Entry>;
          const running = tasks.find(({ status }) => status === 'running');
          const waiting = tasks.find(({ status }) => status === 'queued');
          await record(
            'OUT-048',
            work,
            'sign-in token',
            work.decoded &&
              tasks.length === 2 &&
              typeof running?.started_at === 'string' &&
              waiting?.issue_id === hiddenIssue &&
              tasks.every(({ issue_identifier, issue_title }) => issue_identifier && issue_title),
            'after OUT-047, with a started task on the issue of OUT-037 and a waiting one on an issue of a private project',
            first,
          );
          const limited = await sendCall(server.url, readTasks(first), outsider);
          const seen = JSON.parse(limited.body) as Array<Entry>;
          const closed = seen.find(({ id }) => id === waiting?.id);
          await record(
            'OUT-049',
            limited,
            'sign-in token',
            limited.decoded &&
              seen.length === 2 &&
              closed?.restricted === true &&
              !closed.issue_title &&
              seen.some(({ id, issue_title }) => id === running?.id && issue_title),
            'the member of OUT-038, who is not in the private project of OUT-048',
            first,
          );
          const nothing = await sendCall(server.url, readTasks(first), guest.token);
          await record(
            'OUT-050',
            nothing,
            'sign-in token',
            nothing.response.status === 200 && nothing.decoded && ids(nothing).length === 0,
            'the guest of OUT-004, in whose project the running task of OUT-048 is',
            first,
          );

          // How the agent has been doing (adr-004 decisions 34 to 36).
          await endWork(server, first, signIn, {
            agent,
            runtime: String(agentEntry(owned, agent)?.runtime_id),
            running: String(running?.id),
            issue: String(running?.issue_id),
          });
          const counts = (captured: Captured) => {
            const days = captured.decoded ? (JSON.parse(captured.body) as Array<Entry>) : [];
            const sum = (field: string) =>
              days.reduce((total, day) => total + Number(day[field]), 0);
            return (
              days.every(({ agent_id }) => agent_id === agent) &&
              [sum('task_count'), sum('completed_count'), sum('failed_count')].join() === '3,1,1' &&
              sum('cancelled_count') === 1
            );
          };
          const refusedGuest = (captured: Captured) => captured.response.status === 403;
          const ended =
            'after OUT-050, the agent of OUT-035 has one failed, one completed and one cancelled run';
          for (const [outcome, who, holds, action] of [
            ['OUT-051', signIn, counts, ended],
            ['OUT-052', outsider, counts, 'the member of OUT-038, after OUT-051'],
            ['OUT-053', guest.token, refusedGuest, 'the guest of OUT-004, after OUT-051'],
          ] as const) {
            const activity = await sendCall(server.url, readActivity(first), who);
            await record(outcome, activity, 'sign-in token', holds(activity), action, first);
          }

          const runsOf = (limit: number, before: Option.Option<string> = Option.none()) =>
            readRuns(first, AgentId.make(agent), { limit, before });
          const runsIn = (captured: Captured) =>
            captured.decoded ? (JSON.parse(captured.body) as Array<Entry>) : [];
          const cursorOf = ({ response }: Captured) =>
            Option.fromNullOr(response.headers.get(nextPageHeader));
          const newest = await sendCall(server.url, runsOf(2), signIn);
          await record(
            'OUT-054',
            newest,
            'sign-in token',
            runsIn(newest).length === 2 && Option.isSome(cursorOf(newest)),
            'the runs of OUT-051, two a page',
            first,
          );
          const oldest = await sendCall(server.url, runsOf(2, cursorOf(newest)), signIn);
          await record(
            'OUT-055',
            oldest,
            'sign-in token',
            runsIn(oldest).length === 1 &&
              runsIn(oldest)[0]?.failure_reason === 'agent_error.provider_quota_limit' &&
              Option.isNone(cursorOf(oldest)),
            'the page after OUT-054',
            first,
          );
          const members = await sendCall(server.url, runsOf(20), outsider);
          const closedRuns = runsIn(members).filter(
            ({ issue_id }) => issue_id !== running?.issue_id,
          );
          await record(
            'OUT-056',
            members,
            'sign-in token',
            runsIn(members).length === 3 &&
              closedRuns.length === 1 &&
              closedRuns.every(
                ({ restricted, issue_id, trigger_summary }) =>
                  restricted === true && !issue_id && !trigger_summary,
              ),
            'the member of OUT-038, who is not in the private project of one of the runs',
            first,
          );
          const guestRuns = await sendCall(server.url, runsOf(20), guest.token);
          await record(
            'OUT-057',
            guestRuns,
            'sign-in token',
            refusedGuest(guestRuns),
            'the guest of OUT-004, after OUT-051',
            first,
          );

          const named = (captured: Captured) =>
            captured.decoded &&
            (JSON.parse(captured.body) as Array<Entry>).filter(
              ({ user_id, name, role }) => user_id && name && role !== 'guest',
            ).length === 2;
          for (const [outcome, who, action] of [
            ['OUT-058', signIn, 'after OUT-057, the owner and the member of OUT-038'],
            ['OUT-059', outsider, 'the member of OUT-038'],
            ['OUT-060', guest.token, 'the guest of OUT-004'],
          ] as const) {
            const people = await sendCall(server.url, readMembers(first), who);
            await record(outcome, people, 'sign-in token', named(people), action, first);
          }

          const made = await makeAutopilots(server, first, signIn, agent);
          const hasRun = (captured: Captured) => {
            if (!captured.decoded) return false;
            const { autopilots } = JSON.parse(captured.body) as { autopilots: Array<Entry> };
            const daily = autopilots.find(({ id }) => id === made.daily);
            const once = autopilots.find(({ id }) => id === made.once);
            return (
              daily?.assignee_type === 'squad' &&
              Boolean(daily.next_run_at) &&
              !('last_run_status' in daily) &&
              once?.last_run_status === 'issue_created' &&
              Boolean(once.last_run_at)
            );
          };
          const isOff = (captured: Captured) =>
            captured.decoded && JSON.parse(captured.body).action === 'off';
          const lists = (squads: ReadonlyArray<string>) => (captured: Captured) =>
            captured.decoded && ids(captured).join() === squads.join();
          const autopilotsMade =
            'after OUT-060, the owner has a squad and two autopilots, one of which ran';
          for (const [outcome, call, who, holds, action] of [
            ['OUT-061', readAutopilots(first), signIn, hasRun, autopilotsMade],
            ['OUT-062', readAutopilots(first), guest.token, refusedGuest, 'the guest of OUT-004'],
            ['OUT-063', readAllowance(first), signIn, isOff, 'a server with no run allowance'],
            ['OUT-064', readAllowance(first), guest.token, refusedGuest, 'the guest of OUT-004'],
            ['OUT-065', readSquads(first), signIn, lists([made.squad]), 'the squad of OUT-061'],
            ['OUT-066', readSquads(first), guest.token, lists([]), 'the guest of OUT-004'],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          // The skill list, joined to the agents by the IDs their entries carry.
          const { used, off } = await makeSkills(server, first, signIn, agent);
          const skilled = agentEntry(await sendCall(server.url, readAgents(first), signIn), agent)
            ?.skills as Array<Entry>;
          const isOn = (id: string) => skilled.find((skill) => skill.id === id)?.enabled;
          for (const [outcome, who, action] of [
            [
              'OUT-067',
              signIn,
              'after OUT-061, a skill the agent of OUT-035 uses and one turned off for it',
            ],
            ['OUT-068', outsider, 'the member of OUT-038, after OUT-067'],
          ] as const) {
            const skills = await sendCall(server.url, readSkills(first), who);
            await record(
              outcome,
              skills,
              'sign-in token',
              skills.decoded &&
                ids(skills).join() === [used, off].join() &&
                isOn(used) === true &&
                isOn(off) === false,
              action,
              first,
            );
          }
          const noSkills = await sendCall(server.url, readSkills(first), guest.token);
          await record(
            'OUT-069',
            noSkills,
            'sign-in token',
            refusedGuest(noSkills),
            'the guest of OUT-004, after OUT-067',
            first,
          );

          // The squads and who is in each (adr-004 decision 37), beside the squad of OUT-061.
          const person = String(
            (
              JSON.parse(
                (await sendCall(server.url, readMembers(first), signIn)).body,
              ) as Array<Entry>
            ).find(({ role }) => role === 'member')?.user_id,
          );
          const squad = await makeSquad(server, first, signIn, { agent, person });
          const newestSquad = (captured: Captured) => {
            const entries = captured.decoded ? (JSON.parse(captured.body) as Array<Entry>) : [];
            const newest = entries.at(-1);
            return (
              entries.length === 3 &&
              entries.some(({ status }) => status === 'archived') &&
              newest?.id === squad &&
              newest.leader_id === agent &&
              newest.member_count === 2 &&
              newest.instructions === 'How it works' &&
              typeof newest.handoff_mode === 'string'
            );
          };
          const leaderFirst = (captured: Captured) =>
            captured.decoded &&
            (JSON.parse(captured.body) as Array<Entry>)
              .map(({ member_type, member_id, role }) => `${member_type} ${member_id} ${role}`)
              .join() === `agent ${agent} leader,member ${person} Reviewer`;
          const listed = readSquads(first);
          const roster = readSquadMembers(first, SquadId.make(squad));
          const squadMade = 'after OUT-066, a second squad led by the agent of OUT-035';
          const memberInIt = 'the member of OUT-038, who is in the squad';
          for (const [outcome, call, who, holds, action] of [
            ['OUT-070', listed, signIn, newestSquad, squadMade],
            ['OUT-071', listed, outsider, newestSquad, memberInIt],
            ['OUT-072', roster, signIn, leaderFirst, squadMade],
            ['OUT-073', roster, outsider, leaderFirst, memberInIt],
            ['OUT-074', roster, guest.token, refusedGuest, 'the guest of OUT-004'],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          // What a skill's page reads beyond the list.
          const usedSkill = SkillId.make(used);
          const whole = await sendCall(server.url, readSkill(first, usedSkill), signIn);
          await record(
            'OUT-075',
            whole,
            'sign-in token',
            whole.decoded &&
              (JSON.parse(whole.body) as { files: Array<Entry> }).files
                .map(({ path }) => path)
                .join() === 'references/guide.md,scripts/check.sh',
            'after OUT-067, the skill the agent of OUT-035 uses, which has two files',
            first,
          );
          const history = await sendCall(server.url, readSkillVersions(first, usedSkill), signIn);
          await record(
            'OUT-076',
            history,
            'sign-in token',
            history.response.status === 200 && history.decoded,
            'the history of the skill of OUT-075',
            first,
          );
          const refused = await sendCall(server.url, readSkill(first, usedSkill), guest.token);
          await record(
            'OUT-077',
            refused,
            'sign-in token',
            refusedGuest(refused),
            'the guest of OUT-004, after OUT-075',
            first,
          );
          const nowhere = SkillId.make('00000000-0000-4000-8000-000000000000');
          const missing = await sendCall(server.url, readSkill(first, nowhere), signIn);
          await record(
            'OUT-078',
            missing,
            'sign-in token',
            missing.response.status === 404,
            'an ID that no skill has',
            first,
          );

          const project = await fillAutopilot(server, first, signIn, made.daily);
          const daily = AutopilotId.make(made.daily);
          const once = AutopilotId.make(made.once);
          const hasTriggers = (captured: Captured) => {
            if (!captured.decoded) return false;
            const { autopilot, triggers } = JSON.parse(captured.body);
            const kinds = (triggers as Array<Entry>).map(({ kind }) => kind);
            const webhook = (triggers as Array<Entry>).find(({ kind }) => kind === 'webhook');
            return (
              autopilot.description === 'Record the day.' &&
              kinds.toSorted().join() === 'schedule,webhook' &&
              Boolean(webhook?.webhook_token)
            );
          };
          const page = { limit: 20, offset: 0 };
          const runs = await sendCall(server.url, readAutopilotRuns(first, once, page), signIn);
          const issue = String(runs.decoded && JSON.parse(runs.body).runs[0]?.issue_id);
          const oneRun = (captured: Captured) =>
            captured.decoded && JSON.parse(captured.body).total === 1 && issue !== 'undefined';
          const names = (key: string) => (captured: Captured) =>
            captured.decoded && Boolean(JSON.parse(captured.body)[key]);
          const isMissing = (captured: Captured) => captured.response.status === 404;
          const filled = 'after OUT-066, an autopilot with a prompt, a project and a webhook';
          for (const [outcome, call, who, holds, action] of [
            ['OUT-079', readAutopilot(first, daily), signIn, hasTriggers, filled],
            [
              'OUT-080',
              readAutopilot(first, daily),
              guest.token,
              refusedGuest,
              'the guest of OUT-004',
            ],
            [
              'OUT-081',
              readAutopilotRuns(first, once, page),
              signIn,
              oneRun,
              'the autopilot of OUT-061 that ran',
            ],
            [
              'OUT-082',
              readAutopilotRuns(first, once, page),
              guest.token,
              refusedGuest,
              'the guest of OUT-004',
            ],
            [
              'OUT-083',
              readIssue(first, IssueId.make(issue)),
              signIn,
              names('identifier'),
              'the issue of OUT-081',
            ],
            [
              'OUT-084',
              readIssue(first, IssueId.make(issue)),
              guest.token,
              isMissing,
              'the guest of OUT-004',
            ],
            [
              'OUT-085',
              readProject(first, ProjectId.make(project)),
              signIn,
              names('title'),
              'the project of OUT-079',
            ],
            [
              'OUT-086',
              readProject(first, ProjectId.make(project)),
              guest.token,
              isMissing,
              'the guest of OUT-004',
            ],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          // What that squad worked on last, beside the agent's own issues.
          const given = await makeSquadIssues(server, first, signIn, squad);
          const issuesOfSquad = readSquadIssues(first, SquadId.make(squad), 5);
          const hasKeys = (keys: ReadonlyArray<string>) => (captured: Captured) =>
            captured.decoded &&
            (JSON.parse(captured.body) as { issues: Array<Entry> }).issues
              .map(({ identifier }) => identifier)
              .join() === keys.join();
          for (const [outcome, who, holds, action] of [
            ['OUT-087', signIn, hasKeys(given), 'after OUT-074, the squad has two issues'],
            ['OUT-088', outsider, hasKeys(given), memberInIt],
            ['OUT-089', guest.token, hasKeys([]), 'the guest of OUT-004'],
          ] as const) {
            const reply = await sendCall(server.url, issuesOfSquad, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          // The owner's conversations with agents, which no other member can read.
          const {
            long,
            empty: unused,
            talker,
            talkerRuntime,
            failed,
          } = await makeChats(server, first, signIn);
          type Page = { messages: Array<Entry>; has_more: boolean; next_cursor?: ChatCursor };
          const pageIn = ({ body }: Captured) => JSON.parse(body) as Page;
          const listsWith = (isUnread: (count: number) => boolean) => (captured: Captured) => {
            const entries = captured.decoded ? (JSON.parse(captured.body) as Array<Entry>) : [];
            const [talked, untouched] = [long, unused].map((id) =>
              entries.find((entry) => entry.id === id),
            );
            return (
              entries.length === 3 &&
              entries.some(({ status }) => status === 'archived') &&
              isUnread(Number(talked?.unread_count)) &&
              typeof (talked?.last_message as Entry | null)?.created_at === 'string' &&
              untouched?.unread_count === 0 &&
              untouched.last_message == null
            );
          };
          const messagesOf = (id: string, before?: ChatCursor) =>
            readChatMessages(first, ChatId.make(id), Option.fromUndefinedOr(before));
          const latest = await sendCall(server.url, messagesOf(long), signIn);
          const inOrder = (entries: ReadonlyArray<Entry>) =>
            entries.every(
              ({ created_at }, at) =>
                at === 0 || String(entries[at - 1]?.created_at) <= String(created_at),
            );
          const startsBefore = (captured: Captured) => {
            if (!captured.decoded) return false;
            const { messages, has_more, next_cursor } = pageIn(captured);
            const last = messages.at(-1);
            return (
              has_more &&
              messages.length === 50 &&
              next_cursor?.id === messages[0]?.id &&
              inOrder(messages) &&
              last?.role === 'assistant' &&
              typeof last.failure_reason === 'string'
            );
          };
          const isStart = (captured: Captured) =>
            captured.decoded &&
            !pageIn(captured).has_more &&
            pageIn(captured)
              .messages.map(({ content }) => content)
              .join() === 'Question 1,Answer 1';
          const talking = 'after OUT-089, the owner has talked 26 times with an agent';
          for (const [outcome, call, who, holds, action] of [
            ['OUT-090', readChats(first), signIn, listsWith((count) => count > 0), talking],
            ['OUT-091', messagesOf(long), signIn, startsBefore, 'the newest messages'],
            [
              'OUT-092',
              messagesOf(long, pageIn(latest).next_cursor),
              signIn,
              isStart,
              'the messages before those of OUT-091',
            ],
            [
              'OUT-093',
              markChatRead(first, ChatId.make(long)),
              signIn,
              (reply: Captured) => reply.response.status === 204 && reply.decoded,
              'the conversation of OUT-091',
            ],
            [
              'OUT-094',
              readChats(first),
              signIn,
              listsWith((count) => count === 0),
              'after OUT-093',
            ],
            [
              'OUT-095',
              readChats(first),
              outsider,
              (reply: Captured) => reply.decoded && ids(reply).length === 0,
              'the member of OUT-038, who has none',
            ],
            [
              'OUT-096',
              messagesOf(long),
              outsider,
              refusedGuest,
              'the member of OUT-038, of the conversation of OUT-091',
            ],
            [
              'OUT-097',
              markChatRead(first, ChatId.make(long)),
              outsider,
              refusedGuest,
              'the member of OUT-038, of the conversation of OUT-091',
            ],
            ['OUT-098', messagesOf(agent), signIn, isMissing, 'an ID that is no conversation'],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          const stepsOf = (id: string, after?: number) =>
            readTaskMessages(first, TaskId.make(id), Option.fromUndefinedOr(after));
          const holdsSteps =
            (...expected: ReadonlyArray<number>) =>
            (reply: Captured) =>
              reply.decoded &&
              (JSON.parse(reply.body) as ReadonlyArray<Entry>).map(({ seq }) => seq).join() ===
                expected.join();
          for (const [outcome, call, who, holds, action] of [
            ['OUT-122', stepsOf(failed), signIn, holdsSteps(1, 2, 3, 4, 5, 6), 'the failed reply'],
            ['OUT-123', stepsOf(failed, 4), signIn, holdsSteps(5, 6), 'those after the fourth'],
            ['OUT-124', stepsOf(failed), outsider, isMissing, 'the member of OUT-038'],
            ['OUT-125', stepsOf(agent), signIn, isMissing, 'an ID that is no task'],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          // A message sent to that agent, which no daemon takes.
          const workOf = (id: string) => readChatWork(first, ChatId.make(id));
          const sendIn = (id: string) => sendChatMessage(first, ChatId.make(id), recordedMessage);
          const bodyOf = ({ body }: Captured) => JSON.parse(body) as Entry;
          let taken: Entry = {};
          const isSame = (reply: Captured) =>
            reply.decoded &&
            bodyOf(reply).message_id === taken.message_id &&
            bodyOf(reply).task_id === taken.task_id;
          const holdsOnce = (reply: Captured) =>
            reply.decoded &&
            !pageIn(reply).has_more &&
            pageIn(reply)
              .messages.map(({ id, role, content }) => [id, role, content].join())
              .join(';') === [taken.message_id, 'user', recordedMessage.content].join();
          const worksIn = (reply: Captured) =>
            (bodyOf(reply).tasks as ReadonlyArray<Entry>).map((task) => task.chat_session_id);
          const isConflict = (reply: Captured) =>
            reply.response.status === 409 && !('code' in bodyOf(reply));
          const asked = 'the conversation with no message of OUT-090';
          for (const [outcome, call, who, holds, action] of [
            [
              'OUT-099',
              workOf(unused),
              signIn,
              (reply: Captured) => reply.decoded && bodyOf(reply).task_id === undefined,
              asked,
            ],
            [
              'OUT-178',
              readWorkingChats(first),
              signIn,
              (reply: Captured) => reply.decoded && worksIn(reply).length === 0,
              'before the message of OUT-100',
            ],
            [
              'OUT-100',
              sendIn(unused),
              signIn,
              (reply: Captured) => {
                if (reply.decoded) taken = bodyOf(reply);
                return reply.response.status === 201 && reply.decoded;
              },
              asked,
            ],
            ['OUT-101', sendIn(unused), signIn, isSame, 'the request of OUT-100 again'],
            [
              'OUT-102',
              workOf(unused),
              signIn,
              (reply: Captured) => reply.decoded && bodyOf(reply).task_id === taken.task_id,
              'after OUT-101',
            ],
            [
              'OUT-179',
              readWorkingChats(first),
              signIn,
              (reply: Captured) => reply.decoded && worksIn(reply).join() === unused,
              'after OUT-101',
            ],
            [
              'OUT-180',
              readWorkingChats(first),
              outsider,
              (reply: Captured) => reply.decoded && worksIn(reply).length === 0,
              'the member of OUT-038, after OUT-101',
            ],
            ['OUT-103', messagesOf(unused), signIn, holdsOnce, 'after OUT-101'],
            ['OUT-104', sendIn(unused), outsider, refusedGuest, 'the member of OUT-038'],
            ['OUT-105', workOf(unused), outsider, refusedGuest, 'the member of OUT-038'],
            ['OUT-106', sendIn(agent), signIn, isMissing, 'an ID that is no conversation'],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }
          // Stopped while the message waits, and once the agent has begun, as its computer would tell.
          const inFirst = { 'x-workspace-id': first };
          const { id: stopped } = await post(
            server.url,
            '/api/chat/sessions',
            { agent_id: talker, title: 'Stopped recording' },
            signIn,
            inFirst,
          );
          const ask = async (content: string) => {
            const path = `/api/chat/sessions/${stopped}/messages`;
            return String((await post(server.url, path, { content }, signIn, inFirst)).task_id);
          };
          const early = await ask('Stopped early');
          let late = '';
          const begin = async () => {
            late = await ask('Stopped late');
            // The message of OUT-100 waits for the same computer, so it can be handed out first.
            const claim = `/api/daemon/runtimes/${talkerRuntime}/tasks/claim`;
            for (let taken = ''; taken !== late; ) {
              const { task } = await post(server.url, claim, {}, signIn);
              if (!task) throw new Error('the message to stop was never handed out');
              taken = String((task as Entry).id);
            }
            await post(server.url, `/api/daemon/tasks/${late}/start`, {}, signIn);
            const said = [
              { seq: 1, type: 'text', content: 'The first ' },
              { seq: 2, type: 'tool_use', tool: 'Bash', input: { command: 'ls' } },
              { seq: 3, type: 'text', content: 'half' },
            ];
            const path = `/api/daemon/tasks/${late}/messages`;
            await post(server.url, path, { messages: said }, signIn);
          };
          const stopAs = (task: () => string, who: typeof signIn) => () =>
            sendCall(server.url, stopChatWork(first, TaskId.make(task())), who);
          const stoppedHistory = () => sendCall(server.url, messagesOf(String(stopped)), signIn);
          const handedBack = (reply: Captured) =>
            (bodyOf(reply).cancelled_chat_message as Entry | null | undefined)?.content;
          const says = (lines: string) => (reply: Captured) =>
            reply.decoded &&
            pageIn(reply)
              .messages.map(({ role, content }) => `${role}: ${content}`)
              .join() === lines;
          for (const [outcome, send, holds, action] of [
            [
              'OUT-114',
              stopAs(() => early, signIn),
              (reply: Captured) => reply.decoded && handedBack(reply) === 'Stopped early',
              'a message the agent of OUT-090 has not begun',
            ],
            [
              'OUT-115',
              stopAs(() => early, signIn),
              (reply: Captured) => reply.decoded && handedBack(reply) === undefined,
              'the request of OUT-114 again',
            ],
            ['OUT-116', stoppedHistory, says(''), 'after OUT-114'],
            [
              'OUT-120',
              async () => {
                await begin();
                return stopAs(() => late, outsider)();
              },
              refusedGuest,
              'the member of OUT-038',
            ],
            [
              'OUT-117',
              stopAs(() => late, signIn),
              (reply: Captured) => reply.decoded && handedBack(reply) === undefined,
              'after the agent wrote some text',
            ],
            [
              'OUT-118',
              stoppedHistory,
              says('user: Stopped late,assistant: Stopped.'),
              'after OUT-117',
            ],
            [
              'OUT-119',
              () => sendCall(server.url, readWrittenText(first, TaskId.make(late)), signIn),
              (reply: Captured) => reply.decoded && reply.body.includes('The first '),
              'the work of OUT-117',
            ],
            ['OUT-121', stopAs(() => String(stopped), signIn), isMissing, 'an ID that is no work'],
          ] as const) {
            const reply = await send();
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          const ownAgent = await makeAgent(server, first, signIn, 'Private agent', 'private');
          const startWith = (id: string) => createChat(first, AgentId.make(id));
          let started = '';
          const deleteStarted = () =>
            sendCall(server.url, deleteChat(first, ChatId.make(started)), signIn);
          for (const [outcome, send, holds, action] of [
            [
              'OUT-108',
              () => sendCall(server.url, startWith(talker), signIn),
              (reply: Captured) => {
                if (reply.decoded) started = String(bodyOf(reply).id);
                return reply.response.status === 201 && reply.decoded;
              },
              'the agent of OUT-090',
            ],
            [
              'OUT-109',
              () => sendCall(server.url, startWith(ownAgent), outsider),
              refusedGuest,
              'the member of OUT-038, with an agent private to its owner',
            ],
            [
              'OUT-110',
              () => sendCall(server.url, startWith(long), signIn),
              isMissing,
              'an ID that is no agent',
            ],
            [
              'OUT-111',
              deleteStarted,
              (reply: Captured) => reply.response.status === 204,
              'the conversation of OUT-108',
            ],
            ['OUT-112', deleteStarted, isMissing, 'the request of OUT-111 again'],
          ] as const) {
            const reply = await send();
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          const withFiles = String(
            (
              await post(
                server.url,
                '/api/chat/sessions',
                { agent_id: talker, title: 'Recording with files' },
                signIn,
                { 'x-workspace-id': first },
              )
            ).id,
          );
          const files = await sendFiles(server.url, { workspace: first, chat: withFiles }, signIn);
          const withThem = await sendCall(server.url, messagesOf(withFiles), signIn);
          const listedFiles = withThem.decoded
            ? pageIn(withThem).messages[0]?.attachments
            : undefined;
          await record(
            'OUT-140',
            withThem,
            'sign-in token',
            Array.isArray(listedFiles) &&
              [files.small, files.large, files.text].every((id) =>
                (listedFiles as Array<Entry>).some((entry) => entry.id === id),
              ),
            'a message sent with two images and a text',
            first,
          );
          const isPicture = ({ response }: Captured) =>
            response.status === 200 && isImage(response.headers.get('content-type') ?? '');
          const answers = (status: number) => (reply: Captured) => reply.response.status === status;
          for (const [outcome, call, who, holds, action] of [
            [
              'OUT-141',
              fileImage(files.small, 'download'),
              signIn,
              isPicture,
              'the small image of OUT-140',
            ],
            [
              'OUT-142',
              fileImage(files.large, 'thumbnail'),
              signIn,
              isPicture,
              'the smaller copy of the large image of OUT-140',
            ],
            [
              'OUT-143',
              fileImage(files.large, 'original'),
              signIn,
              isPicture,
              'the large image of OUT-140 as it was sent',
            ],
            [
              'OUT-144',
              fileImage(withFiles, 'download'),
              signIn,
              answers(404),
              'an ID that is no file',
            ],
            [
              'OUT-145',
              fileImage(files.small, 'download'),
              'mul_not-a-token',
              answers(401),
              'the small image of OUT-140',
            ],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            const credential = who === signIn ? 'sign-in token' : 'invalid mul_ token';
            await record(outcome, reply, credential, holds(reply), action);
          }

          const upload = (chat: string | undefined, bytes = recordedImage.bytes) =>
            sendCall(
              server.url,
              uploadChatImage(first, chat === undefined ? undefined : ChatId.make(chat), {
                ...recordedImage,
                bytes,
              }),
              signIn,
            );
          /** Sends with the image last uploaded. */
          const sendImage =
            (submission: string, { content = 'Look at this', isNamed = true } = {}) =>
            () =>
              sendCall(
                server.url,
                sendChatMessage(first, ChatId.make(withFiles), {
                  content,
                  submission,
                  files: isNamed ? [FileId.make(image)] : [],
                }),
                signIn,
              );
          const [attempt, later, last] = [randomUUID(), randomUUID(), randomUUID()];
          let image = '';
          let withImage: Entry = {};
          const isUploaded = (reply: Captured) => {
            if (!reply.decoded) return false;
            const { id, filename, content_type } = bodyOf(reply);
            image = String(id);
            return filename === recordedImage.name && content_type === recordedImage.type;
          };
          const binds = (isBound: boolean) => (reply: Captured) => {
            const ids = reply.decoded ? bodyOf(reply).attachment_ids : undefined;
            withImage = bodyOf(reply);
            return Array.isArray(ids) && (isBound ? ids.join() === image : ids.length === 0);
          };
          const tooLarge = new Uint8Array(parameters.chatUpload.bytes + 1);
          for (const [outcome, sendIt, holds, action] of [
            ['OUT-146', () => upload(withFiles), isUploaded, 'the conversation of OUT-140'],
            ['OUT-147', sendImage(attempt), binds(true), 'the image of OUT-146'],
            [
              'OUT-148',
              sendImage(attempt),
              (reply: Captured) => {
                const { message_id } = withImage;
                return binds(true)(reply) && bodyOf(reply).message_id === message_id;
              },
              'the request of OUT-147 again',
            ],
            [
              'OUT-149',
              sendImage(attempt, { isNamed: false }),
              answers(409),
              'the request of OUT-147 without its image',
            ],
            ['OUT-150', sendImage(later), binds(false), 'the image of OUT-147 in another message'],
            ['OUT-151', sendImage(last, { content: '' }), answers(400), 'an image without text'],
            ['OUT-152', () => upload(undefined), isUploaded, 'for no conversation'],
            ['OUT-153', sendImage(last), binds(true), 'the image of OUT-152'],
            ['OUT-154', () => upload(agent), answers(404), 'an ID that is no conversation'],
            ['OUT-155', () => upload(withFiles, tooLarge), answers(413), 'one byte over the limit'],
          ] as const) {
            const reply = await sendIt();
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          // Messages sent while the agent answers, whose computer says as it starts that a reply can take one.
          const during = ChatId.make(
            String(
              (
                await post(
                  server.url,
                  '/api/chat/sessions',
                  { agent_id: talker, title: 'Recording during a reply' },
                  signIn,
                  inFirst,
                )
              ).id,
            ),
          );
          const claimUntil = async (task: string) => {
            const claim = `/api/daemon/runtimes/${talkerRuntime}/tasks/claim`;
            for (let taken = ''; taken !== task; ) {
              const { task: next } = await post(server.url, claim, {}, signIn);
              if (!next) throw new Error('the message was never handed out');
              taken = String((next as Entry).id);
            }
          };
          const startTaking = (task: string) =>
            post(
              server.url,
              `/api/daemon/tasks/${task}/start`,
              { capabilities: ['task-supplement-v1'] },
              signIn,
            );
          const askDuring = (content: string) =>
            post(server.url, `/api/chat/sessions/${during}/messages`, { content }, signIn, inFirst);
          const say = (content: string, submission: string, steer: boolean) => () =>
            sendCall(
              server.url,
              sendChatMessage(first, during, { content, submission, steer }),
              signIn,
            );
          const answered = await askDuring('The first question');
          await claimUntil(String(answered.task_id));
          const steerKey = randomUUID();
          const waits: Array<Entry> = [];
          let added: Entry = {};
          const waitsNow = (reply: Captured) =>
            (reply.decoded ? ((bodyOf(reply).queued_tasks ?? []) as Array<Entry>) : []).map(
              ({ content }) => content,
            );
          const drafts = () => sendCall(server.url, readDraftRestores(first, during), signIn);
          const draftsHold =
            (...ids: ReadonlyArray<unknown>) =>
            (reply: Captured) =>
              reply.decoded &&
              (bodyOf(reply).restores as Array<Entry>).map(({ id }) => id).join() === ids.join();
          const takeOut = (at: number, to: 'edit' | 'remove') => () =>
            sendCall(
              server.url,
              takeOutQueued(first, during, TaskId.make(String(waits[at]?.task_id)), to),
              signIn,
            );
          const workNow = () => sendCall(server.url, readChatWork(first, during), signIn);
          const historyOf = (lines: string) => (reply: Captured) =>
            reply.decoded &&
            pageIn(reply)
              .messages.map(({ content }) => content)
              .join() === lines;
          let followUp: unknown;
          const finish = (task: unknown) =>
            post(server.url, `/api/daemon/tasks/${task}/complete`, { output: 'An answer' }, signIn);
          const keepsWaiting = (reply: Captured) => {
            waits.push(bodyOf(reply));
            return reply.decoded && bodyOf(reply).queued === true && !bodyOf(reply).steered;
          };
          const isRefused = (reply: Captured) => reply.response.status === 409;
          for (const [outcome, send, holds, action] of [
            [
              'OUT-156',
              say('Steered too early', randomUUID(), true),
              keepsWaiting,
              'before the computer of OUT-090 has begun the reply',
            ],
            [
              'OUT-157',
              workNow,
              (reply: Captured) =>
                waitsNow(reply).join() === 'Steered too early' &&
                bodyOf(reply).supports_queue === true &&
                bodyOf(reply).can_supplement === false,
              'after OUT-156',
            ],
            [
              'OUT-158',
              async () => {
                await startTaking(String(answered.task_id));
                return say('Steered', steerKey, true)();
              },
              (reply: Captured) => {
                added = bodyOf(reply);
                return reply.decoded && added.queued === false && added.steered === true;
              },
              'once it has begun',
            ],
            [
              'OUT-159',
              say('Steered', steerKey, true),
              (reply: Captured) => reply.decoded && bodyOf(reply).message_id === added.message_id,
              'the request of OUT-158 again',
            ],
            [
              'OUT-160',
              say('Steered', steerKey, false),
              isRefused,
              'the request of OUT-158 to wait',
            ],
            [
              'OUT-161',
              async () => {
                waits.push(await askDuring('A second one'));
                return workNow();
              },
              (reply: Captured) =>
                waitsNow(reply).join() === 'Steered too early,A second one' &&
                bodyOf(reply).can_supplement === true,
              'after another message that waits',
            ],
            [
              'OUT-162',
              () => sendCall(server.url, messagesOf(during), signIn),
              historyOf('The first question,Steered'),
              'after OUT-161',
            ],
            [
              'OUT-163',
              takeOut(0, 'edit'),
              (reply: Captured) =>
                reply.decoded &&
                (bodyOf(reply).cancelled_chat_message as Entry).content === 'Steered too early',
              'the message of OUT-156',
            ],
            ['OUT-164', takeOut(0, 'edit'), isRefused, 'the request of OUT-163 again'],
            [
              'OUT-165',
              drafts,
              (reply: Captured) => draftsHold(waits[0]?.message_id)(reply),
              'after OUT-163',
            ],
            [
              'OUT-166',
              () =>
                sendCall(
                  server.url,
                  dropDraftRestore(first, during, String(waits[0]?.message_id)),
                  signIn,
                ),
              (reply: Captured) => reply.response.status === 204,
              'the draft of OUT-165',
            ],
            ['OUT-167', drafts, draftsHold(), 'after OUT-166'],
            [
              'OUT-168',
              takeOut(1, 'remove'),
              (reply: Captured) => reply.decoded,
              'the second message of OUT-161',
            ],
            ['OUT-169', drafts, draftsHold(), 'after OUT-168'],
            [
              'OUT-170',
              () => sendCall(server.url, messagesOf(during), signIn),
              historyOf('The first question,Steered'),
              'after OUT-168',
            ],
            [
              'OUT-171',
              async () => {
                waits.push(await askDuring('Its turn comes'));
                await finish(answered.task_id);
                const reply = await workNow();
                followUp = bodyOf(reply).task_id;
                return reply;
              },
              (reply: Captured) =>
                waitsNow(reply).join() === 'Its turn comes' && followUp !== answered.task_id,
              'after the reply ended without taking in the message of OUT-158',
            ],
            [
              'OUT-172',
              async () => {
                await claimUntil(String(followUp));
                await startTaking(String(followUp));
                await finish(followUp);
                await claimUntil(String(waits[2]?.task_id));
                return takeOut(2, 'edit')();
              },
              isRefused,
              'a message whose turn came',
            ],
          ] as const) {
            const reply = await send();
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          await post(server.url, `/api/agents/${talker}/archive`, {}, signIn, {
            'x-workspace-id': first,
          });
          const turnedAway = await sendCall(server.url, sendIn(long), signIn);
          await record(
            'OUT-107',
            turnedAway,
            'sign-in token',
            isConflict(turnedAway),
            'after the agent was archived',
            first,
          );
          const notStarted = await sendCall(server.url, startWith(talker), signIn);
          await record(
            'OUT-113',
            notStarted,
            'sign-in token',
            notStarted.response.status === 400 && !('code' in bodyOf(notStarted)),
            'after the agent was archived',
            first,
          );

          // Changes of the owner's conversations.
          const [read, spare] = [long, unused].map((id) => ChatId.make(id));
          const noChat = ChatId.make(agent);
          const newTitle = 'A renamed recording';
          const holdsEntry = (expected: Entry) => (reply: Captured) =>
            reply.decoded &&
            Object.entries(expected).every(([key, value]) => bodyOf(reply)[key] === value);
          const entriesOf = (reply: Captured) =>
            reply.decoded ? (JSON.parse(reply.body) as ReadonlyArray<Entry>) : [];
          for (const [outcome, call, holds, action] of [
            [
              'OUT-126',
              renameChat(first, read, newTitle),
              holdsEntry({ id: long, title: newTitle }),
              'the conversation of OUT-091',
            ],
            [
              'OUT-127',
              pinChat(first, read, { pinned: true }),
              holdsEntry({ id: long, pinned: true }),
              'the conversation of OUT-091',
            ],
            [
              'OUT-128',
              archiveChat(first, spare, { archived: true }),
              holdsEntry({ id: unused, status: 'archived' }),
              'the conversation of OUT-100',
            ],
            [
              'OUT-129',
              readChats(first),
              (reply: Captured) => {
                const [pinned] = entriesOf(reply);
                const other = entriesOf(reply).find(({ id }) => id === unused);
                return (
                  pinned?.id === long && pinned.pinned === true && other?.status === 'archived'
                );
              },
              'after OUT-128',
            ],
            [
              'OUT-130',
              renameChat(first, read, '  '),
              (reply: Captured) => reply.response.status === 400 && !('code' in bodyOf(reply)),
              'a title of spaces alone',
            ],
            [
              'OUT-131',
              renameChat(first, noChat, newTitle),
              isMissing,
              'an ID that is no conversation',
            ],
            [
              'OUT-132',
              pinChat(first, noChat, { pinned: true }),
              isMissing,
              'an ID that is no conversation',
            ],
            [
              'OUT-133',
              archiveChat(first, noChat, { archived: true }),
              isMissing,
              'an ID that is no conversation',
            ],
            [
              'OUT-134',
              readAgentsWithArchived(first),
              (reply: Captured) => entriesOf(reply).some(({ id }) => id === talker),
              'after the agent of OUT-090 was archived',
            ],
          ] as const) {
            const reply = await sendCall(server.url, call, signIn);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }

          const told = 'Review each change before it merges.';
          await instruct(server, first, signIn, agent, told);
          const readIts = (id: string) => readAgent(first, AgentId.make(id));
          const tells = (reply: Captured) =>
            reply.decoded && (bodyOf(reply) as Entry).instructions === told;
          for (const [outcome, call, who, holds, action] of [
            [
              'OUT-135',
              readAgents(first),
              signIn,
              // Whether the list gives them is what tells the two bounds apart.
              (reply: Captured) =>
                agentEntry(reply, agent)?.instructions ===
                (release === releases.lower ? told : undefined),
              'after the owner wrote the instructions of the agent of OUT-035',
            ],
            ['OUT-136', readIts(agent), signIn, tells, 'the agent of OUT-135'],
            ['OUT-137', readIts(agent), outsider, tells, 'the member of OUT-038'],
            ['OUT-138', readIts(agent), guest.token, refusedGuest, 'the guest of OUT-004'],
            ['OUT-139', readIts(long), signIn, isMissing, 'an ID that is no agent'],
          ] as const) {
            const reply = await sendCall(server.url, call, who);
            await record(outcome, reply, 'sign-in token', holds(reply), action, first);
          }
        } catch (error) {
          for (const outcome of [
            'OUT-035',
            'OUT-037',
            'OUT-038',
            'OUT-045',
            'OUT-046',
            'OUT-047',
            'OUT-048',
            'OUT-049',
            'OUT-050',
            'OUT-051',
            'OUT-052',
            'OUT-053',
            'OUT-054',
            'OUT-055',
            'OUT-056',
            'OUT-057',
            'OUT-058',
            'OUT-059',
            'OUT-060',
            'OUT-061',
            'OUT-062',
            'OUT-063',
            'OUT-064',
            'OUT-065',
            'OUT-066',
            'OUT-067',
            'OUT-068',
            'OUT-069',
            'OUT-070',
            'OUT-071',
            'OUT-072',
            'OUT-073',
            'OUT-074',
            'OUT-075',
            'OUT-076',
            'OUT-077',
            'OUT-078',
            'OUT-079',
            'OUT-080',
            'OUT-081',
            'OUT-082',
            'OUT-083',
            'OUT-084',
            'OUT-085',
            'OUT-086',
            'OUT-087',
            'OUT-088',
            'OUT-089',
            'OUT-090',
            'OUT-091',
            'OUT-092',
            'OUT-093',
            'OUT-094',
            'OUT-095',
            'OUT-096',
            'OUT-097',
            'OUT-098',
            'OUT-099',
            'OUT-100',
            'OUT-101',
            'OUT-102',
            'OUT-103',
            'OUT-104',
            'OUT-105',
            'OUT-106',
            'OUT-107',
            'OUT-108',
            'OUT-109',
            'OUT-110',
            'OUT-111',
            'OUT-112',
            'OUT-113',
            'OUT-114',
            'OUT-115',
            'OUT-116',
            'OUT-117',
            'OUT-118',
            'OUT-119',
            'OUT-120',
            'OUT-121',
            'OUT-122',
            'OUT-123',
            'OUT-124',
            'OUT-125',
            'OUT-126',
            'OUT-127',
            'OUT-128',
            'OUT-129',
            'OUT-130',
            'OUT-131',
            'OUT-132',
            'OUT-133',
            'OUT-134',
            'OUT-135',
            'OUT-136',
            'OUT-137',
            'OUT-138',
            'OUT-139',
            'OUT-140',
            'OUT-141',
            'OUT-142',
            'OUT-143',
            'OUT-144',
            'OUT-145',
            'OUT-146',
            'OUT-147',
            'OUT-148',
            'OUT-149',
            'OUT-150',
            'OUT-151',
            'OUT-152',
            'OUT-153',
            'OUT-154',
            'OUT-155',
          ])
            if (!stored.has(outcome) && !held.some((line) => line.startsWith(outcome)))
              held.push(`${outcome}: the agent setup failed: ${String(error)}`);
        }

        const elsewhere = await sendCall(server.url, readAgents(second), bound);
        await record(
          'OUT-040',
          elsewhere,
          'mul_ token',
          elsewhere.response.status === 403 &&
            elsewhere.body.includes('token is bound to a different workspace') &&
            !('code' in JSON.parse(elsewhere.body)),
          "a mul_ token bound to the account's first workspace names its second",
          second,
        );

        await server.stopDatabase();
        const down = await send(server.url, 'workspaces', token);
        const action = 'the database container stopped after step 4 of adr-006 decision 23';
        if (down.response.status === 500) await store('OUT-022', down, 'mul_ token', action);
        await record(
          'OUT-008',
          down,
          'mul_ token',
          down.response.status === 503 &&
            /pat lookup unavailable|failed to verify account access/.test(down.body),
          action,
        );

        // Readiness may answer from its last check for a while after the database stops: ask again, a second
        // apart, for up to 60 seconds.
        let unready = await send(server.url, 'readiness', undefined);
        for (let tries = 0; tries < 60 && unready.response.status !== 503; tries += 1) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          unready = await send(server.url, 'readiness', undefined);
        }
        await record(
          'OUT-025',
          unready,
          'none',
          unready.response.status === 503 && JSON.parse(unready.body).status !== 'ok',
          action,
        );
      } finally {
        await server.stop();
      }
      // Every owed outcome this run did not store, whether it was tried and held or has no method yet.
      const bound = release === releases.lower ? 'lower' : 'upper';
      for (const outcome of outcomes)
        if (
          outcome[bound].status === 'owed' &&
          !twoStepOutcomes.has(outcome.id) &&
          !stored.has(outcome.id) &&
          !held.some((line) => line.startsWith(outcome.id))
        )
          held.push(`${outcome.id}: not attempted, no method in adr-004 decision 30`);
      console.log(
        `${release.tag} (${release.sha}) ${server.digest}\nheld:\n  ${held.join('\n  ')}`,
      );
    },
    timeout,
  );
});

/** Recorded by the run below, on a server of its own. */
const twoStepOutcomes: ReadonlySet<string> = new Set([
  'OUT-173',
  'OUT-174',
  'OUT-175',
  'OUT-176',
  'OUT-177',
]);

/** The code an authenticator app shows for a Base32 `secret`, `steps` of 30 seconds from now (RFC 6238). */
const authenticatorCode = (secret: string, steps = 0) => {
  const bits = [...secret.replace(/=+$/, '')]
    .map((letter) =>
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0'),
    )
    .join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps));
  const digest = createHmac('sha1', key).update(counter).digest();
  const number = digest.readUInt32BE((digest.at(-1) ?? 0) & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
};

describe(`recording two-step verification at ${releases.upper.tag}`, () => {
  it(
    'records the challenge and each answer to it',
    async () => {
      const release = releases.upper;
      const server = await startServer(release, {
        MULTICA_TWO_FACTOR_SECRET_KEY: randomBytes(32).toString('base64'),
      });
      try {
        // Turned on as from the web app: the emailed code starts it, and a code of the authenticator confirms it.
        const signIn = await signInAs(server, recordedEmail);
        await post(server.url, '/api/me/two-factor/email-code', {}, signIn);
        const setup = { email_code: server.code };
        const secret = String(
          (await post(server.url, '/api/me/two-factor/totp/setup', setup, signIn)).secret,
        );
        // That of the step before, as each step's code is taken once and the sign-in needs a later one.
        const confirmation = { code: authenticatorCode(secret, -1) };
        const { recovery_codes: recoveryCodes } = (await post(
          server.url,
          '/api/me/two-factor/totp/confirm',
          confirmation,
          signIn,
        )) as { recovery_codes: ReadonlyArray<string> };

        const record = async (
          outcome: string,
          captured: Captured,
          holds: boolean,
          action: string,
        ) => {
          if (!holds)
            throw new Error(`${outcome}: ${captured.response.status}, without the outcome`);
          const exchange = toExchange(
            outcome,
            release,
            server,
            captured,
            'none',
            action,
            undefined,
            `${settings}, MULTICA_TWO_FACTOR_SECRET_KEY set`,
          );
          await writeFile(
            new URL(`../exchanges/fixtures/${release.tag}/${outcome}.json`, import.meta.url),
            `${JSON.stringify(exchange, null, 2)}\n`,
          );
        };
        const firstStep = async () => {
          await post(server.url, '/auth/send-code', { email: recordedEmail });
          const captured = await sendCall(
            server.url,
            onServerHere((here) => verifyCode(here, recordedEmail, server.code)),
            undefined,
          );
          return { captured, reply: JSON.parse(captured.body) as Record<string, unknown> };
        };
        const answer = (challenge: unknown, method: SecondStepMethod, code: string) =>
          sendCall(
            server.url,
            onServerHere((here) =>
              passSecondStep(here, Redacted.make(String(challenge)), method, code),
            ),
            undefined,
          );
        const codeIn = ({ body }: Captured) => (JSON.parse(body) as { code?: unknown }).code;

        const first = await firstStep();
        await record(
          'OUT-173',
          first.captured,
          first.captured.response.status === 403 &&
            first.captured.decoded &&
            !('token' in first.reply) &&
            String(first.reply.methods) === 'totp,recovery_code',
          'the right emailed code for an account with an authenticator app',
        );
        const right = authenticatorCode(secret);
        const wrong = String((Number(right) + 500_000) % 1_000_000).padStart(6, '0');
        const refused = await answer(first.reply.challenge, 'totp', wrong);
        await record(
          'OUT-174',
          refused,
          refused.response.status === 400 && codeIn(refused) === 'invalid_code',
          'a wrong authenticator code for the challenge of OUT-173',
        );
        const passed = await answer(first.reply.challenge, 'totp', right);
        await record(
          'OUT-175',
          passed,
          passed.response.status === 200 && passed.decoded,
          'the right authenticator code for the challenge of OUT-173',
        );
        const over = await answer(first.reply.challenge, 'totp', right);
        await record(
          'OUT-176',
          over,
          over.response.status === 400 && over.decoded,
          'the challenge of OUT-173 again, after it was completed',
        );
        const second = await firstStep();
        const recovered = await answer(
          second.reply.challenge,
          'recovery_code',
          recoveryCodes[0]?.toLowerCase() ?? '',
        );
        await record(
          'OUT-177',
          recovered,
          recovered.response.status === 200 && recovered.decoded,
          'a recovery code, in small letters, for a new challenge',
        );
      } finally {
        await server.stop();
      }
    },
    timeout,
  );
});
