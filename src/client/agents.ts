import { Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { readSignedIn } from './call';
import { openLiterals, tolerantArray } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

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
 * One entry of `GET /api/agents`, an owner's, a member's or a guest's alike: only what the list reads (adr-004
 * decisions 16 and 31). Every other property is dropped.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 31)
 */
export const Agent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  status: AgentState,
  /** @server present by Multica v0.4.17, unconfirmed (adr-004 decision 31) */
  runtime_bound: Schema.Boolean,
  /** @server present by Multica v0.4.40, unconfirmed (adr-004 decision 31) */
  runtime_availability: Schema.optionalKey(MachineAvailability),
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
