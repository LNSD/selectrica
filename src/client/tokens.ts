import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { readUnder, sendIgnoringBodyUnder } from './call';
import type { IssuedCredential } from './credential';

/**
 * The server-issued ID of a personal access token. Only a decoder makes one, so a workspace's or an account's is never
 * sent to be withdrawn.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const TokenId = Schema.String.pipe(Schema.brand('TokenId'));
export type TokenId = typeof TokenId.Type;

/**
 * One personal access token of the account, never the token itself: only what withdrawal reads (adr-014 decision 11).
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const TokenEntry = Schema.Struct({ id: TokenId, token_prefix: Schema.String });
export type TokenEntry = typeof TokenEntry.Type;

/**
 * The account's personal access tokens, sent under the given token to its own server. The list decodes whole or not at
 * all: an entry that does not decode makes it incomplete, and an incomplete list deletes nothing (decision 11).
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const listTokens = (credential: IssuedCredential) =>
  readUnder(
    credential,
    'list access tokens',
    HttpClientRequest.get('/api/tokens'),
    Schema.Array(TokenEntry),
  );

/**
 * Withdraws a personal access token by its ID, sent under the given token to its own server. The server answers with
 * no body.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const deleteToken = (credential: IssuedCredential, id: TokenId) =>
  sendIgnoringBodyUnder(
    credential,
    'withdraw access token',
    HttpClientRequest.delete(`/api/tokens/${encodeURIComponent(id)}`),
    { userEntered: false },
  );
