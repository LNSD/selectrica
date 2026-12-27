import { Cause, Effect, Option, Redacted, Schema } from 'effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { readSignedIn, readUnder } from './call';
import type { IssuedCredential } from './credential';
import { recordRejection } from './evidence';
import { ClientFailure, classify, tookTooLong } from './failure';
import { parameters } from './parameters';
import { type NoteTries, recordRequest } from './record-request';
import { runOn } from './server';
import { tolerantOptional } from './tolerant';

/**
 * The server-issued ID of an account: data is kept under it (adr-014 decision 13). Only a decoder makes one, so it is
 * never taken for a workspace's.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const AccountId = Schema.String.pipe(Schema.brand('AccountId'));
export type AccountId = typeof AccountId.Type;

/**
 * The signed-in account, as `GET /api/me` and the reply to a code check carry it: only what the app reads. The recorded
 * replies at both bounds carry every field; one the app cannot read is null, so it never costs the sign-in.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const Account = Schema.Struct({
  id: AccountId,
  name: Schema.String,
  email: Schema.String,
  /** Where the person's picture is, in any form `personPictureLoad` tells apart. */
  avatar_url: tolerantOptional(Schema.String),
  /** The GitHub account linked to this one. */
  github_login: tolerantOptional(Schema.String),
  /** When the account was made, as the server writes a time. */
  created_at: tolerantOptional(Schema.String),
  /** What the person wrote about themselves for agents to read, empty when nothing. */
  profile_description: tolerantOptional(Schema.String),
});
export type Account = typeof Account.Type;

/** @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence") */
const accountPath = '/api/me';

/**
 * Keeps the reply, which carries the person's details and their picture's address, out of the platform's HTTP cache on
 * disk, which sign-out would not reach.
 */
const uncached = { headers: { 'cache-control': 'no-store' } };

/**
 * The account a credential belongs to, sent under that credential and not the current one: the check of a pasted
 * token before it is saved (adr-014 decision 4) and of a withdrawn one. It signals nothing, so a refusal raises no
 * sign-in prompt.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const readAccountWith = (credential: IssuedCredential) =>
  readUnder(credential, 'check account', HttpClientRequest.get(accountPath, uncached), Account);

/**
 * The account the current credential signs in. Reading it changes nothing on the phone; a refusal ends the sign-in, as
 * any request's does (adr-004 decision 13).
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const readAccount = readSignedIn(
  'check account',
  HttpClientRequest.get(accountPath, uncached),
  Account,
);

/**
 * The session cookie renewal reads and sends (adr-014 decision 3).
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
const sessionCookie = 'multica_auth';

const renewedFrom = (setCookie: string | undefined) =>
  Option.fromUndefinedOr(
    setCookie
      // Folded Set-Cookie headers are joined by commas; split only at a comma that starts the next `name=`, not
      // at one inside an Expires date.
      ?.split(/,(?=\s*[^;,=\s]+=)/)
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith(`${sessionCookie}=`))
      ?.slice(sessionCookie.length + 1)
      .split(';')[0]
      ?.trim(),
  ).pipe(Option.filter((value) => value !== ''));

const renewal = { userEntered: false };

/**
 * The one request of a renewal, and the session its reply renews.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
const renewAt = (url: string, session: Redacted.Redacted<string>, noteTries: NoteTries) =>
  Effect.gen(function* () {
    const client = (yield* HttpClient.HttpClient).pipe(
      HttpClient.filterStatusOk,
      noteTries,
      HttpClient.withScope,
    );
    const request = HttpClientRequest.get(`${url}${accountPath}`, uncached).pipe(
      HttpClientRequest.setHeader('Cookie', `${sessionCookie}=${Redacted.value(session)}`),
    );
    const response = yield* client.execute(request);
    return Option.map(
      Option.filter(
        renewedFrom(response.headers['set-cookie']),
        (renewed) => renewed !== Redacted.value(session),
      ),
      Redacted.make,
    );
  }).pipe(
    Effect.tapError(recordRejection),
    Effect.catch((error) =>
      Effect.flatMap(classify(error, renewal), (failure) =>
        Effect.fail(new ClientFailure({ failure })),
      ),
    ),
    // Scoped around the classification, which reads the body of a refusal.
    Effect.scoped,
    Effect.timeout(parameters.waitLimit),
    Effect.catchTag('TimeoutError', () => Effect.fail(new ClientFailure({ failure: tookTooLong }))),
  );

/**
 * Asks the server to renew a session (adr-014 decision 3, adr-004 decision 5): the session goes as the
 * `multica_auth` cookie on `GET /api/me` only, on the server session it belongs to. A renewed session comes back
 * as a `Set-Cookie`. Every failure, a refusal or a change of server included, is none: renewal never ends a session,
 * and the next ordinary request checks it. It is one attempt within the wait limit, never repeated; only its span and
 * its entry in the record say how it failed.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const renewSession = ({ secret, server }: IssuedCredential) =>
  runOn(
    server,
    recordRequest(server.activity, 'renew session', renewal, (noteTries) =>
      renewAt(server.url, secret, noteTries),
    ),
  ).pipe(
    // Named as the other client calls are; the span fails with the kind before the failure becomes none.
    Effect.withSpan(`client GET ${accountPath}`, {
      attributes: { 'client.name': 'renew session', 'client.repeat': false },
    }),
    Effect.orElseSucceed(() => Option.none<Redacted.Redacted<string>>()),
    // A change of server stops the renewal, not its caller, which renews again on the next return to the app.
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.succeed(Option.none<Redacted.Redacted<string>>())
        : Effect.failCause(cause),
    ),
  );
