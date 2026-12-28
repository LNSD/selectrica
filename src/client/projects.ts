import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { readSignedIn } from './call';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * The server-issued ID of a project. Only a decoder makes one, so it is never taken for another's.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const ProjectId = Schema.String.pipe(Schema.brand('ProjectId'));
export type ProjectId = typeof ProjectId.Type;

/**
 * `GET /api/projects/{id}`: only its title. Read in `server/internal/handler/project.go` at Multica v0.17.0
 * (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const NamedProject = Schema.Struct({ title: Schema.String });
export type NamedProject = typeof NamedProject.Type;

/** @server present by Multica v0.15.0, unconfirmed (no release before it was searched) */
export const readProject = (workspaceId: WorkspaceId, id: ProjectId) =>
  readSignedIn(
    'load project',
    HttpClientRequest.get(`/api/projects/${encodeURIComponent(id)}`, {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    NamedProject,
  );
