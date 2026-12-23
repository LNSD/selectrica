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

/**
 * How a sign-in the server accepted ended, with the email of the account it named; one the phone did not save carries
 * the way to save it again.
 */
export type Ending =
  | { readonly kind: Completion; readonly email: string }
  | {
      readonly kind: 'not-saved';
      readonly email: string;
      readonly retry: SignInNotSaved['retry'];
    };

/** The server a form was drawn for: what is entered in it goes to `url`, and to no other. */
export interface FormServer {
  readonly on: SignInServer;
  /** The address the form was drawn for: none before the session is read, or with no server. */
  readonly url: string | undefined;
}

/**
 * The client's session on the server a form was drawn for. The client moves to another server before the screens hear
 * of it, so an action of a form still drawn for the previous one is interrupted here, before it sends or keeps anything
 * (adr-014 decision 7). The address is compared, not the session: another session on it is still the credential's issuer.
 */
export const sessionOn = ({ on, url }: FormServer) =>
  (on === 'active'
    ? Effect.flatMap(Server, (server) => server.current)
    : Effect.succeed(on.server)
  ).pipe(
    Effect.flatMap((server) => (server.url === url ? Effect.succeed(server) : Effect.interrupt)),
  );

/**
 * Saves the sign-in a method's check was accepted for: the one way every method completes. The server is taken before
 * the check, so what the person entered goes to that server only, and a reply that outlives it is saved nowhere.
 * Only the check fails it, so a phone that could not save is never told as the server's refusal.
 */
export const completeWith = <R>(
  form: FormServer,
  check: (server: ServerSession) => Effect.Effect<Accepted, ClientFailure, R>,
) =>
  Effect.gen(function* () {
    const server = yield* sessionOn(form);
    const { secret, kind, account } = yield* check(server);
    return yield* endingOf((yield* Session).complete(secret, kind, account, server), account.email);
  });

/** How a save ended: a phone that failed is one of the outcomes. */
export const endingOf = (save: SignInNotSaved['retry'], email: string): Effect.Effect<Ending> =>
  Effect.match(save, {
    onFailure: ({ retry }) => ({ kind: 'not-saved', email, retry }),
    onSuccess: (completion) => ({ kind: completion, email }),
  });

/** The failure a sign-in call ended with, unless it was only interrupted. */
export const failureIn = (exit: Exit.Failure<unknown, ClientFailure>): Option.Option<Failure> =>
  Cause.hasInterruptsOnly(exit.cause) ? Option.none() : Option.some(failureOf(exit.cause));
