import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { AccountId } from './account';
import { readSignedIn } from './call';
import { openLiterals, tolerantArray, tolerantOptional } from './tolerant';
import { inWorkspace } from './workspace';
import type { WorkspaceId } from './workspaces';

/**
 * The server-issued ID of a runtime: one tool on one computer. Only a decoder makes one.
 *
 * @server since Multica v0.1.8
 */
export const RuntimeId = Schema.String.pipe(Schema.brand('RuntimeId'));
export type RuntimeId = typeof RuntimeId.Type;

/**
 * Whether the server holds a runtime as reachable.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 32)
 */
export const RuntimeState = openLiterals(['online', 'offline']);

/**
 * What the app reads of a runtime's untyped `metadata`: each version as its tool words it.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 32)
 */
const Versions = Schema.Struct({
  version: tolerantOptional(Schema.String),
  /** The Multica version on the computer. @server present by Multica v0.1.14, unconfirmed (adr-004 decision 32) */
  cli_version: tolerantOptional(Schema.String),
});

/**
 * One entry of `GET /api/runtimes`: only what the app shows (adr-004 decision 32). Every other property is dropped.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 32)
 */
export const Runtime = Schema.Struct({
  id: RuntimeId,
  /** What the computer proposed, as "Tool (host)". */
  name: Schema.String,
  runtime_mode: Schema.String,
  status: RuntimeState,
  provider: tolerantOptional(Schema.String),
  daemon_id: tolerantOptional(Schema.String),
  last_seen_at: tolerantOptional(Schema.String),
  metadata: tolerantOptional(Versions),
  /** @server present by Multica v0.1.21, unconfirmed (adr-004 decision 32) */
  owner_id: tolerantOptional(AccountId),
  /** The name a person gave it. @server present by Multica v0.3.41, unconfirmed (adr-004 decision 32) */
  custom_name: tolerantOptional(Schema.String),
});
export type Runtime = typeof Runtime.Type;

/**
 * The runtimes of one workspace that the caller may see, whole, one entry per tool on a computer (adr-004 decision 32).
 * A guest gets an empty list. `no-store` keeps the reply out of the platform's HTTP cache, which sign-out would not
 * reach.
 *
 * @server present by Multica v0.1.8, unconfirmed (adr-004 decision 32)
 */
export const readRuntimes = (workspaceId: WorkspaceId) =>
  readSignedIn(
    'load runtimes',
    HttpClientRequest.get('/api/runtimes', { headers: { 'cache-control': 'no-store' } }).pipe(
      inWorkspace(workspaceId),
    ),
    tolerantArray(Runtime),
  );
