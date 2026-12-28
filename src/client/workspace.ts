import { Context, type Effect, type Option } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import type { WorkspaceId } from './workspaces';

/** The workspace the user is in (adr-004 decision 5). Workspace selection (SEL-103 to SEL-105) supplies it. */
export class CurrentWorkspace extends Context.Service<
  CurrentWorkspace,
  { readonly current: Effect.Effect<Option.Option<WorkspaceId>> }
>()('client/CurrentWorkspace') {}

/** @server since Multica v0.1.8 */
const workspaceIdHeader = 'X-Workspace-ID';

/** Names the workspace of a request inside one, by `X-Workspace-ID` and never by `X-Workspace-Slug`. */
export const inWorkspace = (workspaceId: WorkspaceId) =>
  HttpClientRequest.setHeader(workspaceIdHeader, workspaceId);
