import { Cause, Effect, type Exit, Option, type Redacted } from 'effect';
import type { Account } from '../../client/account';
import { type ClientFailure, type Failure, failureOf } from '../../client/failure';
import { Server, type ServerSession } from '../../client/server';
import type { SignInKind } from '../../services/environment/environments';
import {
  type Completion,
  Session,
  type SignInNotSaved,
  type SignInServer,
} from '../../services/session';

/** What a method hands over once the server accepted what the person entered: the credential and its account. */
interface Accepted {
  readonly secret: Redacted.Redacted<string>;
  readonly kind: SignInKind;
  readonly account: Account;
}

/** How a sign-in the server accepted ended; one the phone did not save carries the way to save it again. */
export type Ending =
  | { readonly kind: Completion }
  | { readonly kind: 'not-saved'; readonly retry: SignInNotSaved['retry'] };

/** The client's session on the server a form signs in to. */
export const sessionOn = (on: SignInServer) =>
  on === 'active' ? Effect.flatMap(Server, (server) => server.current) : Effect.succeed(on.server);

/**
 * Saves the sign-in a method's check was accepted for: the one way every method completes. The server is taken before
 * the check, so what the person entered goes to that server only, and a reply that outlives it is saved nowhere.
 * Only the check fails it, so a phone that could not save is never told as the server's refusal.
 */
export const completeWith = <R>(
  on: SignInServer,
  check: (server: ServerSession) => Effect.Effect<Accepted, ClientFailure, R>,
) =>
  Effect.gen(function* () {
    const server = yield* sessionOn(on);
    const { secret, kind, account } = yield* check(server);
    return yield* endingOf((yield* Session).complete(secret, kind, account, server));
  });

/** How a save ended: a phone that failed is one of the outcomes. */
export const endingOf = (save: SignInNotSaved['retry']): Effect.Effect<Ending> =>
  Effect.match(save, {
    onFailure: ({ retry }) => ({ kind: 'not-saved', retry }),
    onSuccess: (completion) => ({ kind: completion }),
  });

/** The failure a sign-in call ended with, unless it was only interrupted. */
export const failureIn = (exit: Exit.Failure<unknown, ClientFailure>): Option.Option<Failure> =>
  Cause.hasInterruptsOnly(exit.cause) ? Option.none() : Option.some(failureOf(exit.cause));
