import { Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { Account } from './account';
import { send, sendIgnoringBody } from './call';
import type { ServerSession } from './server';

/**
 * Asks `server` to email a sign-in code (adr-014 decision 2). It is sent once: a second request within the server's
 * wait is refused as too many requests.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const sendCode = (server: ServerSession, email: string) =>
  sendIgnoringBody(
    server,
    'send sign-in code',
    HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post('/auth/send-code'), { email }),
    { userEntered: true },
  );

/**
 * The reply to a code check: the session as `token`, redacted from the moment it is read, and the account it signs in.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
const SignedIn = Schema.Struct({ token: Schema.RedactedFromValue(Schema.String), user: Account });

/**
 * Checks an emailed code with `server` and returns the session it opens and its account (adr-014 decision 2). A wrong or expired
 * code is refused as not accepted, with change it and try again as its next step.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const verifyCode = (server: ServerSession, email: string, code: string) =>
  send(
    server,
    'check sign-in code',
    HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post('/auth/verify-code'), { email, code }),
    SignedIn,
    { userEntered: true },
  );
