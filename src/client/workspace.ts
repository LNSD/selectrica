import { Context, type Effect, type Option } from 'effect';
import { HttpClientRequest } from 'effect/http';

/** The workspace the user is in (adr-004 decision 5). Workspace selection (SEL-103 to SEL-105) supplies it. */
export class CurrentWorkspace extends Context.Service<
  CurrentWorkspace,
  { readonly current: Effect.Effect<Option.Option<string>> }
>()('client/CurrentWorkspace') {}

/** Names the workspace of a request inside one, by `X-Workspace-ID` and never by `X-Workspace-Slug`. */
export const inWorkspace = (workspaceId: string) =>
  HttpClientRequest.setHeader('X-Workspace-ID', workspaceId);
