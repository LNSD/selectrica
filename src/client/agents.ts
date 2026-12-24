import { Effect, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { readSignedIn } from './call';
import { openLiterals, tolerantArray } from './tolerant';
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

/**
 * A detail the list can do without: null when the server gave none or one of another form, so it never costs the agent
 * (adr-018 decision 3).
 */
const detail = <A, I>(schema: Schema.Codec<A, I>) =>
  Schema.optionalKey(
    Schema.NullOr(schema).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
  );

/** @server since Multica v0.1.8 */
const Skill = Schema.Struct({
  name: Schema.String,
  /** @server present by Multica v0.4.0, unconfirmed (adr-018 decision 8) */
  enabled: Schema.optionalKey(Schema.Boolean),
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
  description: detail(Schema.String),
  /** The agent's picture, in any form `emojiOf` or `pictureLoad` tells apart (adr-020 decision 2). */
  avatar_url: detail(Schema.String),
  /** Empty in the reduced entry a guest gets. */
  created_at: detail(Schema.String),
  /** @server present by Multica v0.2.8, unconfirmed (adr-018 decision 8) */
  model: detail(Schema.String),
  /** @server present by Multica v0.3.4, unconfirmed (adr-018 decision 8) */
  thinking_level: detail(Schema.String),
  /** @server present by Multica v0.3.36, unconfirmed (adr-018 decision 8) */
  permission_mode: detail(Schema.String),
  /** @server present by Multica v0.3.36, unconfirmed (adr-018 decision 8) */
  invocation_targets: detail(tolerantArray(InvocationTarget)),
  /** @server present by Multica v0.1.8, unconfirmed (adr-018 decision 8) */
  skills: detail(tolerantArray(Skill)),
  /** @server present by Multica v0.1.9, unconfirmed (adr-018 decision 8) */
  instructions: detail(Schema.String),
});
export type Agent = typeof Agent.Type;

/**
 * The agents of one workspace, whole, with no paging and archived agents left out (adr-004 decision 31). The
 * workspace is named by `X-Workspace-ID` alone, and no query is sent: a query selector would override it.
 *
 * `no-store` keeps the reply, which carries every agent's instructions, out of the platform's HTTP cache on disk, which
 * sign-out would not reach (adr-018 decision 6).
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 31)
 */
export const readAgents = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load agents',
    HttpClientRequest.get('/api/agents', { headers: { 'cache-control': 'no-store' } }).pipe(
      inWorkspace(workspaceId),
    ),
    tolerantArray(Agent),
  );
