import { Cause, Effect, Option, Stream } from 'effect';
import type { KeyValueStore } from 'effect/persistence';
import { cloudUrl } from '../client/server';
import { Environments, type NothingStaged, type StagedServer } from './environment/environments';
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

/**
 * With no server active there is nothing to lose: the first one is active from its choice (adr-014 decision 6). It ends
 * once the session shows the server, so the sign-in it opens never finds none and hands back to setup.
 */
const rememberFirstServer = (url: string) =>
  Effect.gen(function* () {
    const environments = yield* Environments;
    yield* environments.stage(url);
    yield* (yield* Session).forgetTokenWarning;
    yield* environments.commit;
    // The address would only be filled in again.
    yield* orLog('typed address not cleared', clearTypedAddress);
    const { view } = yield* Session;
    yield* Stream.runHead(Stream.filter(view, ({ status }) => status !== 'none'));
  });

/** The active server chosen again: nothing changes, and a replacement left by an earlier run is given up. */
const keepActiveServer = Effect.gen(function* () {
  const environments = yield* Environments;
  const pending = yield* environments.pending;
  if (Option.isSome(pending))
    yield* orLog('staged server not discarded', environments.discard(pending.value.key));
  // An address typed for another server was given up with this choice, so a start does not go back to it.
  yield* orLog('typed address not cleared', clearTypedAddress);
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
    // From here on, a typed address is one typed after this choice, and a start goes back to it.
    yield* orLog('typed address not cleared', clearTypedAddress);
    return { _tag: 'staged' as const, environment: key };
  }).pipe(Effect.withSpan('setup.choose-server'));

/**
 * Gives up a staged replacement the person left. Before a first sign-in it replaces nothing: it is only the server
 * chosen last, so it is kept with its email, as the first one chosen is (adr-014 decision 8). A failure is recorded, and
 * the next choice removes what is left.
 */
export const leaveReplacement = (environment: EnvironmentKey) =>
  Effect.gen(function* () {
    const view = yield* Stream.runHead((yield* Session).view);
    if (Option.exists(view, (session) => session.status === 'signed-out' && !session.connected))
      return;
    yield* orLog('staged server not discarded', (yield* Environments).discard(environment));
  }).pipe(
    // Asked for by a screen that is closing, which must not cut it short.
    Effect.uninterruptible,
    Effect.withSpan('setup.leave-replacement'),
  );

/** Where a start takes up a first connection that was not finished. */
export type LeftOff =
  | { readonly at: 'welcome' }
  | { readonly at: 'server-step' }
  | {
      readonly at: 'sign-in';
      readonly server: 'active' | 'replacement';
      readonly url: string;
      /** A code was asked for and was being entered, so the person was on that page. */
      readonly enteringCode: boolean;
    };

const signInLeft = (on: 'active' | StagedServer, url: string) =>
  Effect.gen(function* () {
    const draft = yield* (yield* Session).draft(on);
    return {
      at: 'sign-in',
      server: on === 'active' ? 'active' : 'replacement',
      url,
      enteringCode: Option.exists(draft, ({ requestedAt }) => requestedAt !== undefined),
    } as const;
  });

/**
 * Where the person left off before a first sign-in, from what is kept on the phone, sending nothing: the server
 * step, with an address typed and not continued with; before that the sign-in to the server last chosen; else welcome.
 * After a first sign-in, a start is on the active server whatever is staged (adr-014 decision 8).
 */
export const leftOff = (
  connected: boolean,
): Effect.Effect<LeftOff, never, Environments | Session | KeyValueStore.KeyValueStore> =>
  Effect.gen(function* () {
    const environments = yield* Environments;
    if (!connected) {
      if (Option.isSome(yield* typedAddress)) return { at: 'server-step' };
      const staged = yield* environments.staged;
      if (Option.isSome(staged))
        return yield* signInLeft(staged.value, staged.value.environment.url);
    }
    const active = yield* environments.active;
    if (Option.isNone(active)) return { at: 'welcome' };
    return yield* signInLeft('active', active.value.url);
  });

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
