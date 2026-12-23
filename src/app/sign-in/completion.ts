import { Cause, Effect, type Exit, Option, type Redacted } from 'effect';
import type { Account } from '../../client/account';
import { type ClientFailure, type Failure, failureOf } from '../../client/failure';
import { Server, type ServerSession } from '../../client/server';
import type { SignInKind } from '../../services/environment/environments';
import { Session } from '../../services/session';

/** What a method hands over once the server accepted what the person entered: the credential and its account. */
interface Accepted {
  readonly secret: Redacted.Redacted<string>;
  readonly kind: SignInKind;
  readonly account: Account;
}

/**
 * Saves the sign-in a method's check was accepted for: the one way every method completes. The server is taken before
 * the check, so a reply that outlives a change of server is saved nowhere.
 */
export const completeWith = <R>(
  check: (server: ServerSession) => Effect.Effect<Accepted, ClientFailure, R>,
) =>
  Effect.gen(function* () {
    const server = yield* (yield* Server).current;
    const { secret, kind, account } = yield* check(server);
    return yield* (yield* Session).complete(secret, kind, account, server);
  });

/** The failure a sign-in call ended with, unless it was only interrupted. */
export const failureIn = (exit: Exit.Failure<unknown, ClientFailure>): Option.Option<Failure> =>
  Cause.hasInterruptsOnly(exit.cause) ? Option.none() : Option.some(failureOf(exit.cause));
