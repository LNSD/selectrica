import { Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { readSignedIn } from './call';
import { tolerantArray } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * One entry of `GET /api/squads`: only what names the squad that runs an autopilot. Read in
 * `server/internal/handler/squad.go` at Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and v0.17.0
 * (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const Squad = Schema.Struct({ id: Schema.String, name: Schema.String });
export type Squad = typeof Squad.Type;

/**
 * The squads of one workspace, whole. A guest gets an empty list. `no-store` keeps the squads' instructions out of the
 * platform's HTTP cache, which sign-out would not reach.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readSquads = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load squads',
    HttpClientRequest.get('/api/squads', { headers: { 'cache-control': 'no-store' } }).pipe(
      inWorkspace(workspaceId),
    ),
    tolerantArray(Squad),
  );
