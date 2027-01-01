import { Effect, Redacted, Result, Schema } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { Account } from './account';
import { sendForAnswer, sendIgnoringBody } from './call';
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

const session = (reply: typeof SignedIn.Type) => ({ kind: 'session' as const, ...reply });

/**
 * The `code` of the 403 that answers an accepted first step when the account has two-step verification. It declares
 * that the server has `POST /auth/two-factor` (adr-014 decision 2).
 *
 * @server since Multica v0.17.3
 */
const secondStepNeededCode = 'two_factor_required';

/**
 * A sign-in that waits for its second step. It is no session: `challenge` only names the sign-in, for ten minutes and five
 * tries. `methods` are the ways the account can pass it here, and a recovery code always is one (upstream
 * `server/internal/handler/two_factor.go`, `requireSecondFactorForLogin`, read at `54933bff`).
 *
 * @server since Multica v0.17.3
 */
const SecondStep = Schema.Struct({
  challenge: Schema.RedactedFromValue(Schema.String),
  methods: Schema.Array(Schema.String),
});
export type SecondStep = typeof SecondStep.Type;

/**
 * Checks an emailed code with `server` and returns the session it opens and its account (adr-014 decision 2), or the second
 * step the account asks for first. A wrong or expired code is refused as not accepted, with change it and try again as
 * its next step.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-014, "Server evidence")
 */
export const verifyCode = (server: ServerSession, email: string, code: string) =>
  sendForAnswer(
    server,
    'check sign-in code',
    HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post('/auth/verify-code'), { email, code }),
    SignedIn,
    { status: 403, code: secondStepNeededCode, schema: SecondStep },
    { userEntered: true },
  ).pipe(
    Effect.map(
      Result.match({
        onSuccess: session,
        onFailure: (step) => ({ kind: 'second-step' as const, step }),
      }),
    ),
  );

/** What a person can pass the second step with in this app. The server also takes a passkey, which the app cannot use. */
export type SecondStepMethod = 'totp' | 'recovery_code';

/**
 * The `code` of the 400 for a sign-in that no longer waits: its time or its tries ran out, or it was completed.
 *
 * @server since Multica v0.17.3
 */
const secondStepOverCode = 'two_factor_challenge_expired';

/**
 * Completes a sign-in that waits for its second step and returns what `verifyCode` withheld, or that the sign-in is over and
 * has to start again. A wrong code is refused as not accepted. The server at `54933bff` takes the method by name
 * (`server/internal/handler/two_factor.go`, `CompleteTwoFactorLogin`).
 *
 * @server since Multica v0.17.3
 * @server covered by `two_factor_required` in docs/arch/adr-014-phone-storage.md
 */
export const passSecondStep = (
  server: ServerSession,
  challenge: Redacted.Redacted<string>,
  method: SecondStepMethod,
  code: string,
) =>
  sendForAnswer(
    server,
    'check second step',
    HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post('/auth/two-factor'), {
      challenge: Redacted.value(challenge),
      method,
      code,
    }),
    SignedIn,
    { status: 400, code: secondStepOverCode, schema: Schema.Unknown },
    { userEntered: true },
  ).pipe(
    Effect.map(
      Result.match({
        onSuccess: session,
        onFailure: () => ({ kind: 'second-step-over' as const }),
      }),
    ),
  );
