import { Option, Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import type { AgentId } from './agents';
import { readPartSignedIn } from './call';
import { TaskId, TaskState } from './tasks';
import { tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * One entry of `GET /api/agents/{id}/tasks`: a run of the agent, over or not (adr-004 decision 35). The server's error
 * text and the run's result are among what is dropped here, so neither can be shown, kept or logged.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 35)
 */
export const Run = Schema.Struct({
  id: TaskId,
  status: TaskState,
  created_at: tolerantOptional(Schema.String),
  started_at: tolerantOptional(Schema.String),
  completed_at: tolerantOptional(Schema.String),
  /** Empty for a run with no issue. */
  issue_id: tolerantOptional(Schema.String),
  /** One word of an open set. @server present by Multica v0.2.14, unconfirmed (adr-004 decision 35) */
  failure_reason: tolerantOptional(Schema.String),
  /** What asked for the run, such as `chat`. @server present by Multica v0.2.20, unconfirmed (adr-004 decision 35) */
  kind: tolerantOptional(Schema.String),
  /** The start of the text that asked for it. @server present by Multica v0.2.20, unconfirmed (adr-004 decision 35) */
  trigger_summary: tolerantOptional(Schema.String),
  /** @server present by Multica v0.8.2, unconfirmed (adr-004 decision 35) */
  restricted: tolerantOptional(Schema.Boolean),
});
export type Run = typeof Run.Type;

/**
 * Where the next page starts, absent on the last one. Its value is the server's own and is sent back as it came.
 *
 * @server present by Multica v0.6.0, unconfirmed (adr-004 decision 35)
 */
const nextCursorHeader = 'X-Agent-Tasks-Next-Cursor';

/**
 * One page of an agent's runs, the last created first, whatever their state. A guest is refused. `no-store` keeps the
 * reply, which carries what people wrote, out of the platform's HTTP cache, which sign-out would not reach.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 35)
 */
export const readRuns = (
  workspaceId: WorkspaceId,
  agentId: AgentId,
  { limit, before }: { readonly limit: number; readonly before: Option.Option<string> },
) =>
  readPartSignedIn(
    'load runs',
    HttpClientRequest.get(`/api/agents/${encodeURIComponent(agentId)}/tasks`, {
      urlParams: { limit, ...(Option.isSome(before) ? { before: before.value } : {}) },
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    tolerantArray(Run),
    nextCursorHeader,
  );
