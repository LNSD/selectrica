import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { AgentId } from './agents';
import { readSignedIn } from './call';
import { tolerantArray } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/** A time as the server writes it, which must be one, or the day of the entry is not known. */
const Moment = Schema.String.check(
  Schema.makeFilter((text) => !Number.isNaN(Date.parse(text)) || 'must be a time'),
);

/**
 * One entry of `GET /api/agent-activity-30d`: the runs of one agent that ended on one UTC day (adr-004 decision 34).
 *
 * @server present by Multica v0.2.20, unconfirmed (adr-004 decision 34)
 */
export const AgentDay = Schema.Struct({
  agent_id: AgentId,
  /** Midnight UTC of the day. */
  bucket_at: Moment,
  /** Every run that ended, cancelled ones included. */
  task_count: Schema.Number,
  failed_count: Schema.Number,
  /** @server present by Multica v0.4.44, unconfirmed (adr-004 decision 34) */
  completed_count: Schema.Number,
  /** The total of the durations, not their mean. @server present by Multica v0.6.0, unconfirmed (adr-004 decision 34) */
  duration_ms: Schema.Number,
  /** How many runs that total is of. @server present by Multica v0.6.0, unconfirmed (adr-004 decision 34) */
  duration_count: Schema.Number,
});
export type AgentDay = typeof AgentDay.Type;

/**
 * How many runs of each agent of a workspace ended on each of the last 30 days, for the agents the caller may see. A
 * guest is refused.
 *
 * @server present by Multica v0.2.20, unconfirmed (adr-004 decision 34)
 */
export const readActivity = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load activity',
    HttpClientRequest.get('/api/agent-activity-30d', {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    tolerantArray(AgentDay),
  );
