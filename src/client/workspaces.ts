import { Effect, Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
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
  /**
   * Where the workspace's logo is, in any form `logoLoad` tells apart. A value that is not text reads as none, so it
   * never costs the workspace.
   *
   * @server since Multica v0.3.14
   */
  avatar_url: Schema.optionalKey(
    Schema.NullOr(Schema.String).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
  ),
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
