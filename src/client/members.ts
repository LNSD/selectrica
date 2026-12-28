import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { AccountId } from './account';
import { readSignedIn } from './call';
import { tolerantArray } from './tolerant';
import type { WorkspaceId } from './workspaces';

/**
 * One entry of `GET /api/workspaces/{id}/members`: only what names an agent's owner (adr-004 decision 36). The email
 * address, the role and the rest are dropped here, so none reaches storage or a log.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 36)
 */
export const Member = Schema.Struct({
  user_id: AccountId,
  name: Schema.String,
});
export type Member = typeof Member.Type;

/**
 * The members of one workspace, whole. The path names the workspace, so no `X-Workspace-ID` is sent. `no-store` keeps the
 * email addresses in the reply out of the platform's HTTP cache, which sign-out would not reach.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 36)
 */
export const readMembers = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load members',
    HttpClientRequest.get(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
      headers: { 'cache-control': 'no-store' },
    }),
    tolerantArray(Member),
  );
