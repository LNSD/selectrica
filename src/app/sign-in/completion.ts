import { Cause, Effect, type Exit, Option, type Redacted } from 'effect';
import type { Account } from '../../client/account';
import { type ClientFailure, type Failure, failureOf } from '../../client/failure';
import type { SignInKind } from '../../services/environment/environments';
import { Session } from '../../services/session';

/** What a method hands over once the server accepted what the person entered: the credential and its account. */
interface Accepted {
  readonly secret: Redacted.Redacted<string>;
  readonly kind: SignInKind;
  readonly account: Account;
}

/** Saves the sign-in a method's check was accepted for: the one way every method completes. */
export const completeWith = <R>(check: Effect.Effect<Accepted, ClientFailure, R>) =>
  Effect.gen(function* () {
    const { secret, kind, account } = yield* check;
    return yield* (yield* Session).complete(secret, kind, account);
  });

/** The failure a sign-in call ended with, unless it was only interrupted. */
export const failureIn = (exit: Exit.Failure<unknown, ClientFailure>): Option.Option<Failure> =>
  Cause.hasInterruptsOnly(exit.cause) ? Option.none() : Option.some(failureOf(exit.cause));
