import { Effect, Option, Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { readSignedIn } from './call';
import type { SquadId } from './squads';
import { isUnreadable, tolerantArray, tolerantOptional } from './tolerant';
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

/**
 * One entry of `GET /api/issues`: only what a squad's recent work shows, and whose the issue is. Every other property,
 * the description among them, is dropped here, so none reaches storage or a log.
 * Read in `server/internal/handler/issue.go` at the same two releases.
 *
 * @server present by Multica v0.4.5, unconfirmed (no release before it takes the whole request)
 */
export const Issue = Schema.Struct({
  /** Its key, such as `ACM-412`. */
  identifier: Schema.String,
  title: Schema.String,
  /** The key of its status, such as `in_progress`. */
  status: Schema.String,
  /** What a workspace calls a status of its own; empty for a built-in one, which has its key alone. */
  status_name: tolerantOptional(Schema.String),
  updated_at: tolerantOptional(Schema.String),
  assignee_type: tolerantOptional(Schema.String),
  assignee_id: tolerantOptional(Schema.String),
});
export type Issue = typeof Issue.Type;

/** @server present by Multica v0.4.5, unconfirmed (no release before it takes the whole request) */
const IssuePage = Schema.Struct({ issues: tolerantArray(Issue) });

/**
 * The issues assigned to a squad, the last changed first; none from a server that does not know `assignee_filters`,
 * which arrived in Multica v0.3.2. Such a server ignores it and answers with anyone's issues, so one that is not the
 * squad's tells. `sort` takes `updated_at` from v0.4.5; the releases just before it refuse the request.
 *
 * `no-store` keeps the reply, which carries every description, out of the platform's HTTP cache, which sign-out would
 * not reach.
 *
 * @server present by Multica v0.4.5, unconfirmed (`assignee_filters`, `sort` and `direction` read at every release tag)
 */
export const readSquadIssues = (workspaceId: WorkspaceId, squadId: SquadId, limit: number) =>
  readSignedIn(
    'load squad work',
    HttpClientRequest.get('/api/issues', {
      urlParams: {
        assignee_filters: `squad:${squadId}`,
        sort: 'updated_at',
        direction: 'desc',
        limit,
      },
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    IssuePage,
  ).pipe(
    Effect.map(({ issues }) =>
      issues.every(
        (issue) =>
          isUnreadable(issue) || (issue.assignee_type === 'squad' && issue.assignee_id === squadId),
      )
        ? Option.some(issues)
        : Option.none(),
    ),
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
