import { Effect, Option, Redacted, Result } from 'effect';
import { readAccountWith } from '../../src/client/account';
import { readActivity } from '../../src/client/agent-activity';
import { AgentId, readAgent, readAgents, readAgentsWithArchived } from '../../src/client/agents';
import { parseUrl } from '../../src/client/api-root';
import {
  AutopilotId,
  readAllowance,
  readAutopilot,
  readAutopilotRuns,
  readAutopilots,
} from '../../src/client/autopilots';
import { readCapabilities } from '../../src/client/capabilities';
import {
  archiveChat,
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
import { Credential } from '../../src/client/credential';
import { FileId } from '../../src/client/files';
import {
  type FileCopy,
  fileImageLoad,
  type ImageFailed,
  type ImageLoad,
  logoLoad,
  pictureLoad,
} from '../../src/client/image';
import { IssueId, readIssue, readSquadIssues } from '../../src/client/issues';
import { readMembers } from '../../src/client/members';
import { ProjectId, readProject } from '../../src/client/projects';
import { readRuns } from '../../src/client/runs';
import { Server } from '../../src/client/server';
import { readReadiness } from '../../src/client/server-check';
import { passSecondStep, sendCode, verifyCode } from '../../src/client/sign-in';
import { readSkill, readSkills, readSkillVersions, SkillId } from '../../src/client/skills';
import { readSquadMembers, readSquads, SquadId } from '../../src/client/squads';
import { readTaskMessages } from '../../src/client/task-messages';
import { readTasks, TaskId } from '../../src/client/tasks';
import { onServerHere } from '../../src/client/test-transport';
import { deleteToken, listTokens, TokenId } from '../../src/client/tokens';
import { readWorkspaces, WorkspaceId } from '../../src/client/workspaces';
import type { RouteCalls } from './check';
import type { Exchange } from './exchange';

/** The message the send calls are built with; the stored exchange keeps none. */
export const recordedMessage = {
  content: 'A recorded message',
  submission: '5b0f7a52-3c1d-4e7a-8f6b-2d9c41e0a713',
};
/** The image the upload calls are built with; the stored exchange keeps none. */
export const recordedImage = {
  name: 'recorded image.png',
  type: 'image/png',
  bytes: new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  ),
};
/** The email and code the sign-in calls are built with; the stored exchange keeps neither. */
export const recordedEmail = 'account@example.test';
export const recordedCode = '000000';
/** The token ID the withdrawal call names; the stored exchange keeps the server's. */
export const recordedTokenId = TokenId.make('recorded-token');

/** Runs a call that is sent under an explicit credential, with the credential the exchange names. */
const underCredential = <A, E, R>(
  call: (credential: Parameters<typeof readAccountWith>[0]) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const credential = yield* (yield* Credential).current.pipe(Effect.orDie);
    return yield* call(Option.getOrThrow(credential));
  });

/** How the load of an image ends. */
const endOf = <R>(load: Effect.Effect<Uint8Array, ImageFailed, R>) =>
  load.pipe(
    Effect.as('loaded' as const),
    Effect.catch(({ problem }) => Effect.succeed(problem)),
  );
const imageAt = (load: ImageLoad) => (address: string) =>
  endOf(onServerHere(({ url }) => Option.getOrThrow(load(url, address))));
/** One copy of an image of a conversation. */
export const fileImage = (id: string, copy: FileCopy) =>
  endOf(fileImageLoad(FileId.make(id), copy));
export const logoAt = imageAt(logoLoad);
export const pictureAt = imageAt(pictureLoad);

/** The skill a stored request names in its path. */
const skillIn = ({ path }: { readonly path: string }) => SkillId.make(path.split('/')[3] ?? '');
/** The conversation a stored request names in its path. */
const chatIn = ({ path }: { readonly path: string }) => ChatId.make(path.split('/')[4] ?? '');
/** The ID a request's path names, after `/api` and the collection. */
const named = ({ request }: Exchange) => request.path.split('/')[3] ?? '';

/** The client's own call for each route, as the app makes it. */
export const calls: RouteCalls = {
  config: readCapabilities,
  workspaces: readWorkspaces,
  // The setup check's readiness read, against the server the exchange names.
  readiness: Effect.gen(function* () {
    const { url } = yield* (yield* Server).current;
    return yield* readReadiness(Result.getOrThrow(parseUrl(url)).root);
  }),
  account: underCredential(readAccountWith),
  'send-code': onServerHere((here) => sendCode(here, recordedEmail)),
  'verify-code': onServerHere((here) => verifyCode(here, recordedEmail, recordedCode)),
  'second-step': onServerHere((here) =>
    passSecondStep(here, Redacted.make('recorded-challenge'), 'totp', recordedCode),
  ),
  tokens: underCredential(listTokens),
  'delete-token': underCredential((credential) => deleteToken(credential, recordedTokenId)),
  // The workspace the exchange was recorded in, as the app names the chosen one.
  agents: ({ inputs, request }) => {
    const workspace = WorkspaceId.make(inputs.workspace ?? '');
    return request.query === '' ? readAgents(workspace) : readAgentsWithArchived(workspace);
  },
  agent: (exchange) =>
    readAgent(WorkspaceId.make(exchange.inputs.workspace ?? ''), AgentId.make(named(exchange))),
  runtimes: (exchange) => readRuntimes(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  skills: (exchange) => readSkills(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  skill: ({ inputs, request }) =>
    readSkill(WorkspaceId.make(inputs.workspace ?? ''), skillIn(request)),
  'skill-versions': ({ inputs, request }) =>
    readSkillVersions(WorkspaceId.make(inputs.workspace ?? ''), skillIn(request)),
  tasks: (exchange) => readTasks(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  activity: (exchange) => readActivity(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  // The page the exchange was recorded for: as many entries, and the same cursor.
  runs: ({ inputs, request }) => {
    const query = new URLSearchParams(request.query);
    return readRuns(
      WorkspaceId.make(inputs.workspace ?? ''),
      AgentId.make(request.path.split('/')[3] ?? ''),
      { limit: Number(query.get('limit')), before: Option.fromNullOr(query.get('before')) },
    );
  },
  members: (exchange) => readMembers(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  autopilots: (exchange) => readAutopilots(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  'autopilot-allowance': (exchange) =>
    readAllowance(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  squads: (exchange) => readSquads(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  'squad-members': ({ inputs, request }) =>
    readSquadMembers(
      WorkspaceId.make(inputs.workspace ?? ''),
      SquadId.make(request.path.split('/')[3] ?? ''),
    ),
  autopilot: (exchange) =>
    readAutopilot(
      WorkspaceId.make(exchange.inputs.workspace ?? ''),
      AutopilotId.make(named(exchange)),
    ),
  'autopilot-runs': (exchange) => {
    const query = new URLSearchParams(exchange.request.query);
    return readAutopilotRuns(
      WorkspaceId.make(exchange.inputs.workspace ?? ''),
      AutopilotId.make(named(exchange)),
      { limit: Number(query.get('limit')), offset: Number(query.get('offset')) },
    );
  },
  issue: (exchange) =>
    readIssue(WorkspaceId.make(exchange.inputs.workspace ?? ''), IssueId.make(named(exchange))),
  project: (exchange) =>
    readProject(WorkspaceId.make(exchange.inputs.workspace ?? ''), ProjectId.make(named(exchange))),
  'squad-issues': ({ inputs, request }) => {
    const query = new URLSearchParams(request.query);
    return readSquadIssues(
      WorkspaceId.make(inputs.workspace ?? ''),
      SquadId.make((query.get('assignee_filters') ?? '').replace('squad:', '')),
      Number(query.get('limit')),
    );
  },
  chats: (exchange) => readChats(WorkspaceId.make(exchange.inputs.workspace ?? '')),
  'chats-working': ({ inputs }) => readWorkingChats(WorkspaceId.make(inputs.workspace ?? '')),
  // The part the exchange was recorded for, by the same cursor.
  'chat-messages': ({ inputs, request }) => {
    const query = new URLSearchParams(request.query);
    const id = query.get('before_id');
    return readChatMessages(
      WorkspaceId.make(inputs.workspace ?? ''),
      chatIn(request),
      id === null
        ? Option.none()
        : Option.some({ created_at: query.get('before_created_at') ?? '', id }),
    );
  },
  'chat-read': ({ inputs, request }) =>
    markChatRead(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request)),
  'chat-work': ({ inputs, request }) =>
    readChatWork(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request)),
  'chat-send': ({ inputs, request }) =>
    sendChatMessage(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request), recordedMessage),
  // The agent goes in the body, which is not stored with an exchange.
  'chat-start': ({ inputs }) =>
    createChat(WorkspaceId.make(inputs.workspace ?? ''), AgentId.make('an-agent')),
  'chat-delete': ({ inputs, request }) =>
    deleteChat(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request)),
  // What changes goes in the body, which is not stored with an exchange.
  'chat-rename': ({ inputs, request }) =>
    renameChat(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request), 'A title'),
  'chat-pin': ({ inputs, request }) =>
    pinChat(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request), { pinned: true }),
  'chat-archive': ({ inputs, request }) =>
    archiveChat(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request), { archived: true }),
  'chat-stop': (exchange) =>
    stopChatWork(WorkspaceId.make(exchange.inputs.workspace ?? ''), TaskId.make(named(exchange))),
  'chat-take-out': ({ inputs, request }) => {
    const query = new URLSearchParams(request.query);
    return takeOutQueued(
      WorkspaceId.make(inputs.workspace ?? ''),
      ChatId.make(query.get('chat_session_id') ?? ''),
      TaskId.make(request.path.split('/')[3] ?? ''),
      query.get('queue_action') === 'edit' ? 'edit' : 'remove',
    );
  },
  'chat-drafts': ({ inputs, request }) =>
    readDraftRestores(WorkspaceId.make(inputs.workspace ?? ''), chatIn(request)),
  'chat-draft-drop': ({ inputs, request }) =>
    dropDraftRestore(
      WorkspaceId.make(inputs.workspace ?? ''),
      chatIn(request),
      request.path.split('/')[6] ?? '',
    ),
  'chat-steps': ({ inputs, request }) => {
    const since = new URLSearchParams(request.query).get('since');
    return readTaskMessages(
      WorkspaceId.make(inputs.workspace ?? ''),
      TaskId.make(request.path.split('/')[3] ?? ''),
      since === null ? Option.none() : Option.some(Number(since)),
    );
  },
  // For which conversation is in the body, which the stored exchange does not keep.
  'file-upload': ({ inputs }) =>
    uploadChatImage(WorkspaceId.make(inputs.workspace ?? ''), undefined, recordedImage),
  'file-image': ({ request }) => {
    const [, , , id = '', copy] = request.path.split('/');
    return fileImage(id, copy as FileCopy);
  },
  avatar: ({ request }) => logoAt(request.path),
  'agent-picture': ({ request }) => pictureAt(request.path),
};
