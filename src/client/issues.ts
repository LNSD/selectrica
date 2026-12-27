import { Option, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { readSignedIn } from './call';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * The server-issued ID of an issue. Only a decoder makes one, so it is never taken for another's.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const IssueId = Schema.String.pipe(Schema.brand('IssueId'));
export type IssueId = typeof IssueId.Type;

/**
 * `GET /api/issues/{id}`: only what names an issue. Read in `server/internal/handler/issue.go` at Multica v0.15.0
 * (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and v0.17.0 (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const NamedIssue = Schema.Struct({ identifier: Schema.String, title: Schema.String });
export type NamedIssue = typeof NamedIssue.Type;

/**
 * `no-store` keeps the issue's text, which the app does not read, out of the platform's HTTP cache, which sign-out would
 * not reach.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const readIssue = (workspaceId: WorkspaceId, id: IssueId) =>
  readSignedIn(
    'load issue',
    HttpClientRequest.get(`/api/issues/${encodeURIComponent(id)}`, {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    NamedIssue,
  );

/** The letters, a dash and the number an issue is known by. Anything else is not put in an address. */
const issueKey = /^[\p{L}\p{N}_]+-\d+$/u;

/**
 * The page of an issue in the server's web app, for the phone's browser. None unless the server named its web app with
 * an `http` or `https` address, which alone may be opened: any other scheme could start another app on the phone. An
 * address holding a name or a password is refused too, as it can pass for another site.
 *
 * @server present by Multica v0.15.0, unconfirmed (its path is read in upstream `packages/core/paths/paths.ts` alone)
 */
export const issueAddress = (
  webApp: Option.Option<string>,
  workspaceSlug: string,
  key: string,
): Option.Option<string> =>
  Option.flatMap(webApp, (sent) => {
    if (!issueKey.test(key) || workspaceSlug === '') return Option.none();
    let base: URL;
    try {
      base = new URL(sent.trim());
    } catch {
      return Option.none();
    }
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return Option.none();
    if (base.username !== '' || base.password !== '') return Option.none();
    const under = base.pathname.replace(/\/+$/, '');
    return Option.some(
      `${base.origin}${under}/${encodeURIComponent(workspaceSlug)}/issues/${encodeURIComponent(key)}`,
    );
  });
