import { Effect, Option, Redacted } from 'effect';
import type { HttpClient } from 'effect/http';
import { readAccountWith } from '../client/account';
import type { IssuedCredential } from '../client/credential';
import type { ClientFailure } from '../client/failure';
import { parameters } from '../client/parameters';
import type { Server } from '../client/server';
import { deleteToken, listTokens, type TokenEntry, type TokenId } from '../client/tokens';

/** What is known of a pasted token after asking its server to withdraw it: `unconfirmed` means it may still work. */
export type Withdrawal = 'withdrawn' | 'unconfirmed';

/**
 * The token to delete for `secret`: the one listed entry whose prefix it starts with. None when no entry matches or
 * several do, since deleting a guess could withdraw another token of the person's (adr-014 decision 11).
 */
export const tokenToDelete = (
  listed: ReadonlyArray<TokenEntry>,
  secret: string,
): Option.Option<TokenId> => {
  const [only, ...others] = listed.filter(
    ({ token_prefix }) => token_prefix !== '' && secret.startsWith(token_prefix),
  );
  return only !== undefined && others.length === 0 ? Option.some(only.id) : Option.none();
};

const refusedAsInvalid = (error: ClientFailure) => error.failure.kind === 'signed-out';

/**
 * Withdraws a pasted token, within one wait limit for the list, the deletion and the check (adr-014 decision 11). Only
 * an invalid-credential refusal, at any step, confirms the withdrawal. It never fails, so the caller can go on to
 * destroy the secret, which it must not do before. Nothing it sends signals a refused credential, and all of it goes
 * to the server session the token belongs to.
 */
export const withdraw = (
  token: IssuedCredential,
): Effect.Effect<Withdrawal, never, HttpClient.HttpClient | Server> =>
  Effect.gen(function* () {
    const listed = yield* Effect.result(listTokens(token));
    if (listed._tag === 'Failure') {
      if (refusedAsInvalid(listed.failure)) return 'withdrawn' as const;
    } else {
      const id = tokenToDelete(listed.success, Redacted.value(token.secret));
      if (Option.isSome(id)) {
        const deleted = yield* Effect.result(deleteToken(token, id.value));
        if (deleted._tag === 'Failure' && refusedAsInvalid(deleted.failure))
          return 'withdrawn' as const;
      }
    }
    const checked = yield* Effect.result(readAccountWith(token));
    return checked._tag === 'Failure' && refusedAsInvalid(checked.failure)
      ? ('withdrawn' as const)
      : ('unconfirmed' as const);
  }).pipe(
    Effect.timeoutOrElse({
      duration: parameters.waitLimit,
      orElse: () => Effect.succeed('unconfirmed' as const),
    }),
  );
