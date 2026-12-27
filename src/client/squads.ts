import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { AccountId } from './account';
import { AgentId } from './agents';
import { readSignedIn } from './call';
import { tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * The server-issued ID of a squad. Only a decoder makes one, so it is never taken for an agent's.
 *
 * @server present by Multica v0.3.0, unconfirmed (adr-004 decision 37)
 */
export const SquadId = Schema.String.pipe(Schema.brand('SquadId'));
export type SquadId = typeof SquadId.Type;

/**
 * One entry of `GET /api/squads`: only what the list and a squad's page read (adr-004 decision 37). Every other
 * property, the preview of three members among them, is dropped.
 *
 * @server present by Multica v0.3.0, unconfirmed (adr-004 decision 37)
 */
export const Squad = Schema.Struct({
  id: SquadId,
  name: Schema.String,
  /** Always an agent. */
  leader_id: AgentId,
  /** @server present by Multica v0.3.8, unconfirmed (adr-004 decision 37) */
  member_count: Schema.Number,
  description: tolerantOptional(Schema.String),
  instructions: tolerantOptional(Schema.String),
  /**
   * `leader` or `direct`, or a later mode, as sent. @server present by Multica v0.13.0, unconfirmed (adr-004 decision
   * 37)
   */
  handoff_mode: tolerantOptional(Schema.String),
  /** The squad's picture, in the forms an agent's has (adr-020 decision 2). */
  avatar_url: tolerantOptional(Schema.String),
});
export type Squad = typeof Squad.Type;

/**
 * What stops members that hand an issue to each other directly: how often two of them may pass it back and forth, and
 * how often it may change hands in 24 hours. The server fixes both and sends neither.
 *
 * @server present by Multica v0.13.0, unconfirmed (adr-004 decision 37)
 */
export const handoffLimits = { backAndForth: 3, inADay: 20 } as const;

/** What a person wrote about a member's part in the squad; empty when nobody did. */
const role = tolerantOptional(Schema.String);

/**
 * One entry of `GET /api/squads/{id}/members`: an agent or a person (adr-004 decision 37). One of another kind cannot
 * be read, and leaves its place in the list.
 *
 * @server present by Multica v0.3.0, unconfirmed (adr-004 decision 37)
 */
export const SquadMember = Schema.Union([
  Schema.Struct({ member_type: Schema.Literal('agent'), member_id: AgentId, role }),
  Schema.Struct({ member_type: Schema.Literal('member'), member_id: AccountId, role }),
]);
export type SquadMember = typeof SquadMember.Type;

/**
 * The squads of one workspace, whole, the oldest first and archived ones left out. A guest gets none. `no-store` keeps
 * the reply, which carries every squad's instructions, out of the platform's HTTP cache, which sign-out would not
 * reach.
 *
 * @server present by Multica v0.3.0, unconfirmed (adr-004 decision 37)
 */
export const readSquads = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load squads',
    HttpClientRequest.get('/api/squads', { headers: { 'cache-control': 'no-store' } }).pipe(
      inWorkspace(workspaceId),
    ),
    tolerantArray(Squad),
  );

/**
 * The members of one squad, whole, in the order they joined. A guest is refused.
 *
 * @server present by Multica v0.3.0, unconfirmed (adr-004 decision 37)
 */
export const readSquadMembers = (workspaceId: WorkspaceId, squadId: SquadId) =>
  readSignedIn(
    'load squad members',
    HttpClientRequest.get(`/api/squads/${encodeURIComponent(squadId)}/members`, {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    tolerantArray(SquadMember),
  );
