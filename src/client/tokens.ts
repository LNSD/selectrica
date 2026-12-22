import type { Redacted } from 'effect';
import { Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { authorizationHeader, read, sendIgnoringBody } from './call';

/**
 * One personal access token of the account, never the token itself: only what withdrawal reads (adr-014 decision 11).
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const TokenEntry = Schema.Struct({ id: Schema.String, token_prefix: Schema.String });
export type TokenEntry = typeof TokenEntry.Type;

/**
 * The account's personal access tokens, sent under the given token. The list decodes whole or not at all: an entry
 * that does not decode makes it incomplete, and an incomplete list deletes nothing (decision 11).
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const listTokens = (credential: Redacted.Redacted<string>) =>
  read(
    'list access tokens',
    authorizationHeader(HttpClientRequest.get('/api/tokens'), credential),
    Schema.Array(TokenEntry),
  );

/**
 * Withdraws a personal access token by its ID, sent under the given token. The server answers with no body.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const deleteToken = (credential: Redacted.Redacted<string>, id: string) =>
  sendIgnoringBody(
    'withdraw access token',
    authorizationHeader(
      HttpClientRequest.delete(`/api/tokens/${encodeURIComponent(id)}`),
      credential,
    ),
    { userEntered: false },
  );
