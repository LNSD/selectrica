import { Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { readSignedIn } from './call';
import { tolerantArray } from './tolerant';

/**
 * The server-issued ID of a workspace. Only a decoder makes one, so it is never taken for an account's.
 *
 * @server since Multica v0.1.8
 */
export const WorkspaceId = Schema.String.pipe(Schema.brand('WorkspaceId'));
export type WorkspaceId = typeof WorkspaceId.Type;

/**
 * One entry of `GET /api/workspaces`, for a member or a guest alike (adr-004 decisions 4 and 16): only what the
 * app reads. A guest's narrowed `context`, `repos` and `settings` are not read. Each field arrived with the shape.
 *
 * @server since Multica v0.1.8
 */
export const Workspace = Schema.Struct({
  id: WorkspaceId,
  name: Schema.String,
  slug: Schema.String,
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type Workspace = typeof Workspace.Type;

/**
 * The workspaces the user belongs to (adr-004 decision 28). It needs the credential and no workspace header, and
 * pages in no style. Its feature-off 403s: none (upstream `9a9818f`).
 *
 * @server since Multica v0.1.8
 */
export const readWorkspaces = readSignedIn(
  'load workspaces',
  HttpClientRequest.get('/api/workspaces'),
  tolerantArray(Workspace),
);
