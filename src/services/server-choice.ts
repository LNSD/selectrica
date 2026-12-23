import { Cause, Effect, Option, Stream } from 'effect';
import type { KeyValueStore } from 'effect/persistence';
import { cloudUrl } from '../client/server';
import { Environments, type NothingStaged } from './environment/environments';
import type { EnvironmentKey, StorageFailure } from './environment/record';
import { Session } from './session';
import { clearTypedAddress, typedAddress } from './typed-address';

/**
 * What choosing a server in setup led to:
 * - `signed-in`: it is the active server and signed in, so there is nothing to do;
 * - `active`: it is the active server, remembered just now or before, and waits for its sign-in;
 * - `staged`: another server stays active until signing in to this one succeeds.
 */
export type ServerChoice =
  | { readonly _tag: 'signed-in' }
  | { readonly _tag: 'active' }
  | { readonly _tag: 'staged'; readonly environment: EnvironmentKey };

/** A cleanup that the choice does not depend on: its failure is recorded and does not fail the choice. */
const orLog = <R>(what: string, cleanup: Effect.Effect<void, StorageFailure, R>) =>
  cleanup.pipe(Effect.catch((failure) => Effect.logWarning(what, Cause.fail(failure))));

/** With no server active there is nothing to lose: the first one is active from its choice (adr-014 decision 6). */
const rememberFirstServer = (url: string) =>
  Effect.gen(function* () {
    const environments = yield* Environments;
    yield* environments.stage(url);
    yield* environments.commit;
    // The address would only be filled in again.
    yield* orLog('typed address not cleared', clearTypedAddress);
  });

/** The active server chosen again: nothing changes, and a replacement left by an earlier run is given up. */
const keepActiveServer = Effect.gen(function* () {
  const environments = yield* Environments;
  const pending = yield* environments.pending;
  if (Option.isSome(pending))
    yield* orLog('staged server not discarded', environments.discard(pending.value.key));
  const view = yield* Stream.runHead((yield* Session).view);
  const signedIn = Option.exists(view, ({ status }) => status === 'signed-in');
  return { _tag: signedIn ? ('signed-in' as const) : ('active' as const) };
});

/**
 * Applies the server chosen in setup, Multica Cloud at the tap or a checked one on **Continue**. It sends nothing, and
 * never removes the server in use.
 */
export const chooseServer = (
  url: string,
): Effect.Effect<
  ServerChoice,
  StorageFailure | NothingStaged,
  Environments | Session | KeyValueStore.KeyValueStore
> =>
  Effect.gen(function* () {
    const active = yield* (yield* Environments).active;
    if (Option.isNone(active)) {
      yield* rememberFirstServer(url);
      return { _tag: 'active' as const };
    }
    if (active.value.url === url) return yield* keepActiveServer;
    // The active server stays as it is, sign-in and data included, until sign-in on this one succeeds (decision 8).
    const { key } = yield* (yield* Environments).stage(url);
    return { _tag: 'staged' as const, environment: key };
  }).pipe(Effect.withSpan('setup.choose-server'));

/** Gives up a staged replacement the person left. A failure is recorded, and the next choice removes what is left. */
export const leaveReplacement = (environment: EnvironmentKey) =>
  Effect.flatMap(Environments, (environments) =>
    orLog('staged server not discarded', environments.discard(environment)),
  ).pipe(
    // Asked for by a screen that is closing, which must not cut it short.
    Effect.uninterruptible,
    Effect.withSpan('setup.leave-replacement'),
  );

/**
 * The self-hosted address to show again: the one typed and not yet remembered, else the server whose sign-in was
 * interrupted, else the active one; empty when there is none. Multica Cloud has no address to type.
 */
export const keptAddress = Effect.gen(function* () {
  const typed = yield* typedAddress;
  if (Option.isSome(typed)) return typed.value;
  const environments = yield* Environments;
  const active = yield* environments.active;
  return Option.match(
    Option.orElse(yield* environments.pending, () => active),
    {
      onNone: () => '',
      onSome: ({ url }) => (url === cloudUrl ? '' : url),
    },
  );
});
