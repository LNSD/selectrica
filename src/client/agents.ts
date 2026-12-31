import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { AccountId } from './account';
import { readSignedIn } from './call';
import { RuntimeId } from './computers';
import { SkillId } from './skills';
import { openLiterals, tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * The server-issued ID of an agent. Only a decoder makes one, so it is never taken for a workspace's.
 *
 * @server since Multica v0.1.8
 */
export const AgentId = Schema.String.pipe(Schema.brand('AgentId'));
export type AgentId = typeof AgentId.Type;

/**
 * An agent's stored state (adr-004 decision 31). A guest's entry carries the empty string, kept as an unknown value
 * like any other the app does not know.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 31)
 */
export const AgentState = openLiterals(['idle', 'working', 'blocked', 'error', 'offline']);
export type AgentState = typeof AgentState.Type;

/**
 * Whether the agent's machine is reachable, sent only to a plain member (adr-004 decision 31).
 *
 * @server present by Multica v0.4.40, unconfirmed (adr-004 decision 31)
 */
export const MachineAvailability = openLiterals(['online', 'unstable', 'offline']);
export type MachineAvailability = typeof MachineAvailability.Type;

/** @server since Multica v0.1.8 */
const Skill = Schema.Struct({
  /** As `GET /api/skills` lists it. */
  id: tolerantOptional(SkillId),
  name: Schema.String,
  /** @server present by Multica v0.4.0, unconfirmed (adr-018 decision 8) */
  enabled: Schema.optionalKey(Schema.Boolean),
  /** Whether this person may not open it. @server present by Multica v0.17.0, unconfirmed (adr-018 decision 8) */
  restricted: tolerantOptional(Schema.Boolean),
});

/**
 * Who may use an agent, by kind; the ID that comes with it is not read (adr-018 decision 2).
 *
 * @server present by Multica v0.3.36, unconfirmed (adr-018 decision 8)
 */
const InvocationTarget = Schema.Struct({ target_type: Schema.String });

/**
 * One entry of `GET /api/agents`, an owner's, a member's or a guest's alike: only what the list and
 * the detail read (adr-004 decisions 16 and 31, adr-018 decision 8). Every other property is dropped.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 31)
 */
export const Agent = Schema.Struct({
  id: AgentId,
  name: Schema.String,
  status: AgentState,
  /** @server present by Multica v0.4.17, unconfirmed (adr-004 decision 31) */
  runtime_bound: Schema.Boolean,
  /** @server present by Multica v0.4.40, unconfirmed (adr-004 decision 31) */
  runtime_availability: Schema.optionalKey(MachineAvailability),
  /** The runtime it is on, as `GET /api/runtimes` lists it; empty for a guest or with none (adr-004 decision 32). */
  runtime_id: tolerantOptional(RuntimeId),
  description: tolerantOptional(Schema.String),
  /** The agent's picture, in any form `emojiOf` or `pictureLoad` tells apart (adr-020 decision 2). */
  avatar_url: tolerantOptional(Schema.String),
  /** Empty in the reduced entry a guest gets. */
  created_at: tolerantOptional(Schema.String),
  /** @server present by Multica v0.2.8, unconfirmed (adr-018 decision 8) */
  model: tolerantOptional(Schema.String),
  /** @server present by Multica v0.3.4, unconfirmed (adr-018 decision 8) */
  thinking_level: tolerantOptional(Schema.String),
  /** @server present by Multica v0.3.36, unconfirmed (adr-018 decision 8) */
  permission_mode: tolerantOptional(Schema.String),
  /** @server present by Multica v0.3.36, unconfirmed (adr-018 decision 8) */
  invocation_targets: tolerantOptional(tolerantArray(InvocationTarget)),
  /** @server present by Multica v0.1.8, unconfirmed (adr-018 decision 8) */
  skills: tolerantOptional(tolerantArray(Skill)),
  /** Left out since Multica v0.17.3, whose `readAgent` gives them. @server present by Multica v0.1.9, unconfirmed (adr-018 decision 8) */
  instructions: tolerantOptional(Schema.String),
  /** Whose agent it is; empty or absent for a guest. @server present by Multica v0.1.8, unconfirmed (adr-018 decision 8) */
  owner_id: tolerantOptional(AccountId),
  /** How many tasks it may run at once. @server present by Multica v0.1.8, unconfirmed (adr-018 decision 8) */
  max_concurrent_tasks: tolerantOptional(Schema.Number),
});
export type Agent = typeof Agent.Type;

/**
 * The agents of one workspace, whole, with no paging and archived agents left out (adr-004 decision 31). The
 * workspace is named by `X-Workspace-ID` alone, and no query is sent: a query selector would override it.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 31)
 */
export const readAgents = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load agents',
    HttpClientRequest.get('/api/agents').pipe(inWorkspace(workspaceId)),
    tolerantArray(Agent),
  );

/**
 * The agents of one workspace, whole, the archived ones among them: for the name of one that a conversation is with.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readAgentsWithArchived = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load archived agents',
    HttpClientRequest.get('/api/agents', { urlParams: { include_archived: 'true' } }).pipe(
      inWorkspace(workspaceId),
    ),
    tolerantArray(Agent),
  );

/**
 * What the app reads of `GET /api/agents/{id}` beyond the list.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/internal/handler/agent.go` at both bounds, `2e230d5e` and `88c2c27d`)
 */
const AgentDetail = Schema.Struct({ instructions: Schema.String });

/**
 * The instructions of one agent, which the list leaves out since Multica v0.17.3. An agent that is gone answers 404 and
 * one the caller may not see 403.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/cmd/server/router.go` at both bounds, `2e230d5e` and `88c2c27d`)
 */
export const readAgent = (workspaceId: WorkspaceId, agentId: AgentId) =>
  readSignedIn(
    'load agent',
    HttpClientRequest.get(`/api/agents/${encodeURIComponent(agentId)}`).pipe(
      inWorkspace(workspaceId),
    ),
    AgentDetail,
  );
