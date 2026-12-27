import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { readSignedIn } from './call';
import { tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * The server-issued ID of a skill. Only a decoder makes one.
 *
 * @server since Multica v0.1.8
 */
export const SkillId = Schema.String.pipe(Schema.brand('SkillId'));
export type SkillId = typeof SkillId.Type;

/**
 * Where a skill was imported from, of what the server keeps with it. Only the kind of source is read: anyone who may
 * edit the skill can write the address beside it, so the app never reads one.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/internal/handler/skill.go` at `2e230d5e`)
 */
const Origin = Schema.Struct({ type: Schema.String });

/**
 * What the app reads of a skill's untyped `config`.
 *
 * @server present by Multica v0.1.8, unconfirmed (upstream `server/internal/handler/skill.go` at that tag)
 */
const Config = Schema.Struct({ origin: tolerantOptional(Origin) });

/**
 * One entry of `GET /api/skills`: only what the app shows. The reply holds no content, no files and nothing about agents.
 *
 * @server present by Multica v0.1.8, unconfirmed (upstream `server/internal/handler/skill.go` at that tag)
 */
export const Skill = Schema.Struct({
  id: SkillId,
  name: Schema.String,
  description: tolerantOptional(Schema.String),
  updated_at: tolerantOptional(Schema.String),
  /** Absent or null for a skill made in Multica. */
  config: tolerantOptional(Config),
});
export type Skill = typeof Skill.Type;

/**
 * The skills of one workspace that the caller may see, whole and in name order. `no-store` keeps the reply out of the
 * platform's HTTP cache, which sign-out would not reach.
 *
 * @server present by Multica v0.1.8, unconfirmed (upstream `server/cmd/server/router.go` at that tag, and at both bounds, `2e230d5e` and `1d0a8180`)
 */
export const readSkills = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load skills',
    HttpClientRequest.get('/api/skills', { headers: { 'cache-control': 'no-store' } }).pipe(
      inWorkspace(workspaceId),
    ),
    tolerantArray(Skill),
  );

/**
 * One file of a skill, whole. The server stores text only, at most 1 MiB of it.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/internal/handler/skill.go` at `2e230d5e`)
 */
const SkillFile = Schema.Struct({ path: Schema.String, content: Schema.String });

/**
 * What the app reads of `GET /api/skills/{id}` beyond the list: the Markdown an agent is given, and the files beside it in
 * path order.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/internal/handler/skill.go` at `2e230d5e`)
 */
const SkillDetail = Schema.Struct({
  content: Schema.String,
  files: tolerantOptional(tolerantArray(SkillFile)),
});
export type SkillDetail = typeof SkillDetail.Type;

/**
 * The content and files of one skill. A skill that is gone answers 404 and one the caller may not see 403. `no-store`
 * keeps the reply, which carries what people wrote, out of the platform's HTTP cache, which sign-out would not reach.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/cmd/server/router.go` at both bounds, `2e230d5e` and `1d0a8180`)
 */
export const readSkill = (workspaceId: WorkspaceId, skillId: SkillId) =>
  readSignedIn(
    'load skill',
    HttpClientRequest.get(`/api/skills/${encodeURIComponent(skillId)}`, {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    SkillDetail,
  );

/**
 * One entry of a skill's history, of which only the number is read.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/internal/handler/skill_version.go` at `2e230d5e`)
 */
const SkillVersion = Schema.Struct({ version: Schema.Int });

/**
 * A skill's history, the newest entry first; empty for a skill that has none.
 *
 * @server present by Multica v0.15.0, unconfirmed (upstream `server/cmd/server/router.go` at both bounds, `2e230d5e` and `1d0a8180`)
 */
export const readSkillVersions = (workspaceId: WorkspaceId, skillId: SkillId) =>
  readSignedIn(
    'load skill version',
    HttpClientRequest.get(`/api/skills/${encodeURIComponent(skillId)}/versions`, {
      headers: { 'cache-control': 'no-store' },
    }).pipe(inWorkspace(workspaceId)),
    tolerantArray(SkillVersion),
  );
