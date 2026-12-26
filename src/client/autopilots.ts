import { Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { readSignedIn } from './call';
import { tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

// Every shape here was read in `server/internal/handler/autopilot.go` at Multica v0.15.0
// (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and v0.17.0 (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`).

/**
 * The server-issued ID of an autopilot. Only a decoder makes one.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const AutopilotId = Schema.String.pipe(Schema.brand('AutopilotId'));
export type AutopilotId = typeof AutopilotId.Type;

/**
 * One entry of `GET /api/autopilots`: what says how it stands and who runs it. The prompt and the rest are dropped
 * here. Its open values are kept as sent, so the screen that words them also words one it does not know.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const Autopilot = Schema.Struct({
  id: AutopilotId,
  title: Schema.String,
  status: Schema.String,
  /** Why the server stopped it, null when a person paused it. */
  pause_reason: tolerantOptional(Schema.String),
  /** `agent` or `squad`, whose ID follows. */
  assignee_type: tolerantOptional(Schema.String),
  assignee_id: tolerantOptional(Schema.String),
  /** When a run last started or was skipped. A run that fails before it starts leaves it as it was. */
  last_run_at: tolerantOptional(Schema.String),
  /** How the last run stands; left out when it never ran. */
  last_run_status: tolerantOptional(Schema.String),
  /** The soonest run of its enabled schedules; left out unless it is active. */
  next_run_at: tolerantOptional(Schema.String),
  /** The kinds of its enabled triggers; left out with none. */
  trigger_kinds: tolerantOptional(Schema.Array(Schema.String)),
});
export type Autopilot = typeof Autopilot.Type;

/**
 * The autopilots of one workspace, whole, archived ones left out. A guest is refused. `no-store` keeps the reply, which
 * carries prompts the app never reads, out of the platform's HTTP cache, which sign-out would not reach.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readAutopilots = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load autopilots',
    HttpClientRequest.get('/api/autopilots', {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    Schema.Struct({ autopilots: tolerantArray(Autopilot) }),
  );

/**
 * How much of its allowance of runs a workspace has used. `reached` is true only where the server holds runs back for
 * it, and is null, as `reset_at` is, on a server with no allowance.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const Allowance = Schema.Struct({
  reached: tolerantOptional(Schema.Boolean),
  /** When the next period starts. */
  reset_at: tolerantOptional(Schema.String),
});
export type Allowance = typeof Allowance.Type;

/** @server present by Multica v0.15.0, unconfirmed (no release before it was searched) */
export const readAllowance = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load autopilot allowance',
    HttpClientRequest.get('/api/autopilots/usage', {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    Allowance,
  );
