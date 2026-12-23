import {
  Cause,
  Context,
  Effect,
  Equivalence,
  Layer,
  Option,
  Redacted,
  Ref,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from 'effect';
import type { HttpClient } from 'effect/http';
import { KeyValueStore } from 'effect/persistence';
import { type Account, AccountId, readAccountWith, renewSession } from '../client/account';
import {
  Credential,
  CredentialUnavailable,
  type IssuedCredential,
  RefusedCredential,
} from '../client/credential';
import type { ClientFailure } from '../client/failure';
import { parameters } from '../client/parameters';
import { type Server, Server as ServerService, type ServerSession } from '../client/server';
import { appMoves, DeviceSignals } from '../client/signals';
import { deleteToken, listTokens } from '../client/tokens';
import {
  type ActiveSession,
  Environments as EnvironmentsService,
  type SignIn,
  type SignInKind,
} from './environment/environments';
import { type EnvironmentKey, records, type StorageFailure } from './environment/record';
import type { SecretFailure } from './environment/secrets';

/** The account last signed in on a server, kept until sign-out so its copy can be restored (adr-014 decision 13). */
const AccountRecord = Schema.Struct({
  id: AccountId,
  name: Schema.String,
  email: Schema.String,
});
export type AccountRecord = typeof AccountRecord.Type;

/** A sign-out that has started and not finished; persisted first and cleared last (adr-014 decision 11). */
const SignOutMarker = Schema.Struct({ account: AccountId });

/**
 * The email and when a code was last asked for, kept per server until sign-in succeeds (adr-014 decision 16). The
 * phone stores that instant as epoch milliseconds.
 */
const Draft = Schema.Struct({
  email: Schema.String,
  requestedAt: Schema.optionalKey(Schema.DateTimeUtcFromMillis),
});
export type Draft = typeof Draft.Type;

const accountKey = 'account';
const signOutKey = 'sign-out';
const draftKey = 'sign-in/draft';
/** App settings: set once the phone has signed in to a server, so a later start opens sign-in, not setup. */
const connectedKey = 'first-connection';

/**
 * What the screens show of the session on the active server. A view may be read after a change of server, so
 * `environment` says which server its account belongs to:
 * - `none`: no server is remembered yet;
 * - `signed-out`: nothing is signed in; `account` is the account whose copy stays readable after a refusal;
 * - `signed-in`: a sign-in is saved; `unreadable` when the protected store could not be read, which keeps it.
 */
export type SessionView =
  | { readonly status: 'none' }
  | {
      readonly status: 'signed-out';
      readonly environment: EnvironmentKey;
      readonly url: string;
      readonly account: Option.Option<AccountRecord>;
      readonly connected: boolean;
    }
  | {
      readonly status: 'signed-in';
      readonly environment: EnvironmentKey;
      readonly url: string;
      readonly account: AccountRecord;
      readonly unreadable: boolean;
    };

/** How a sign-out ended for a pasted token: withdrawn, or possibly still working (adr-014 decision 11). */
export type Withdrawal = 'withdrawn' | 'unconfirmed' | 'not-needed';

/** A sign-in reply arrived for a server that is no longer active: nothing was saved (adr-014 decision 14). */
export type Completion = 'signed-in' | 'stale';

export class Session extends Context.Service<
  Session,
  {
    /** The session now, then every change. */
    readonly view: Stream.Stream<SessionView>;
    /** The sign-in draft of the active server. */
    readonly draft: Effect.Effect<Option.Option<Draft>>;
    /** Keeps the email and when its code was asked for; never the code (adr-014 decision 16). */
    readonly saveDraft: (draft: Draft) => Effect.Effect<void>;
    /**
     * Saves a sign-in on the server session `issuer`, where the credential was accepted, for the account the server
     * named, after finishing any interrupted sign-out there. Data of a different account stored on this server is
     * removed first (adr-014 decisions 1, 11 and 13). Once the server has changed the reply is stale, even when the
     * new server has the same address.
     */
    readonly complete: (
      secret: Redacted.Redacted<string>,
      kind: SignInKind,
      account: Account,
      issuer: ServerSession,
    ) => Effect.Effect<Completion>;
    /** Signs out on the active server and keeps the server (adr-014 decision 11). */
    readonly signOut: Effect.Effect<Withdrawal>;
    /** Asks the server to renew a code session; on start and on a return to the app (adr-014 decision 3). */
    readonly renew: Effect.Effect<void>;
    /** Whether a sign-in prompt is open; the app's layout shows it (adr-004 decision 13). */
    readonly prompt: Stream.Stream<boolean>;
    /** Opens the prompt, as "Sign in again" does; signals of a refused credential open it on their own. */
    readonly openPrompt: Effect.Effect<void>;
    /** The prompt closed, signed in or dismissed. */
    readonly closePrompt: Effect.Effect<void>;
  }
>()('sign-in/Session') {}

/** The sign-in of a server as last read from the protected store, kept in memory: none when signed out. */
interface Loaded {
  readonly environment: EnvironmentKey;
  readonly signIn: Option.Option<SignIn>;
}

/** What a server shows from the moment a sign-out starts: nothing of the account. */
const signedOutOf = (environment: EnvironmentKey, url: string): SessionView => ({
  status: 'signed-out',
  environment,
  url,
  account: Option.none(),
  connected: true,
});

const sameSecret = Redacted.makeEquivalence(Equivalence.String);

/**
 * Withdraws a pasted token, within one wait limit for the list, the deletion and the check (adr-014 decision 11). It
 * deletes only for one unambiguous prefix match across a complete list, and only an invalid-credential refusal, at
 * any step, confirms the withdrawal. Nothing it sends signals a refused credential, and all of it goes to the
 * server session the token belongs to.
 */
export const withdraw = (token: IssuedCredential) => {
  const refusedAsInvalid = (error: ClientFailure) => error.failure.kind === 'signed-out';
  return Effect.gen(function* () {
    const listed = yield* Effect.result(listTokens(token));
    if (listed._tag === 'Failure') {
      if (refusedAsInvalid(listed.failure)) return 'withdrawn' as const;
    } else {
      const value = Redacted.value(token.secret);
      const matches = listed.success.filter(
        ({ token_prefix }) => token_prefix !== '' && value.startsWith(token_prefix),
      );
      const [only] = matches;
      if (matches.length === 1 && only !== undefined) {
        const deleted = yield* Effect.result(deleteToken(token, only.id));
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
};

/**
 * The session on the active server, and the credential, refusal signal and prompt the client's requests use
 * (adr-004 decisions 5 and 13, adr-014 decisions 1 to 5 and 11 to 16).
 */
export const layer = Layer.effectContext(
  Effect.gen(function* () {
    const environments = yield* EnvironmentsService;
    const store = yield* KeyValueStore.KeyValueStore;
    const signals = yield* DeviceSignals;
    // The client's services the session's own requests run on: renewal and withdrawal.
    const client = yield* Effect.context<HttpClient.HttpClient | Server>();
    const settings = records(store, Schema.Boolean);
    const lock = Semaphore.makeUnsafe(1);

    // The sign-in last read from the protected store, for the server it belongs to; read again after each change.
    const loaded = yield* Ref.make(Option.none<Loaded>());
    const view = yield* SubscriptionRef.make<SessionView>({ status: 'none' });
    const prompt = yield* SubscriptionRef.make(false);
    // The sign-in whose refusal already offered the prompt: it is offered once (prd-007, "Refresh and recover").
    const offered = yield* Ref.make(Option.none<string>());

    const accountOf = (environment: EnvironmentKey) =>
      environments.records({ environment }, AccountRecord);
    const markerOf = (environment: EnvironmentKey) =>
      environments.records({ environment }, SignOutMarker);
    const draftOf = (environment: EnvironmentKey) => environments.records({ environment }, Draft);

    const activeServer = environments.active;

    /** Whether a sign-out started there and has not finished. */
    const isSigningOut = (environment: EnvironmentKey) =>
      Effect.map(markerOf(environment).get(signOutKey), Option.isSome);

    /** The sign-in requests may use: none from the moment a sign-out starts. */
    const usableSignIn = (environment: EnvironmentKey) =>
      Effect.flatMap(isSigningOut(environment), (signingOut) =>
        signingOut ? Effect.succeed(Option.none<SignIn>()) : environments.signedIn(environment),
      );

    /**
     * Reads the sign-in of the active server, with the server and the session on it that it belongs to: none when
     * signed out. It is read from memory once read, a signed-out server included; a failed read is kept for the next
     * try.
     */
    const readSignIn = Effect.gen(function* () {
      const active = yield* environments.activeSession;
      if (Option.isNone(active)) return Option.none<ActiveSession & { signIn: SignIn }>();
      // Taken before the read of the protected store, which may outlast a change of server.
      const { environment, server } = active.value;
      const cached = yield* Ref.get(loaded);
      const signIn =
        Option.isSome(cached) && cached.value.environment === environment
          ? cached.value.signIn
          : yield* usableSignIn(environment).pipe(
              Effect.tap((signIn) => Ref.set(loaded, Option.some({ environment, signIn }))),
            );
      return Option.map(signIn, (signIn) => ({ environment, server, signIn }));
    });

    /** Rebuilds what the screens show from storage; a protected store that fails shows the sign-in as kept. */
    const refreshView = Effect.gen(function* () {
      const active = yield* activeServer;
      if (Option.isNone(active)) return yield* SubscriptionRef.set(view, { status: 'none' });
      const { key: environment, url } = active.value;
      if (yield* isSigningOut(environment).pipe(Effect.orElseSucceed(() => false)))
        return yield* SubscriptionRef.set(view, signedOutOf(environment, url));
      const account = yield* accountOf(environment)
        .get(accountKey)
        .pipe(Effect.orElseSucceed(() => Option.none<AccountRecord>()));
      const connected = Option.getOrElse(
        yield* settings.get(connectedKey).pipe(Effect.orElseSucceed(() => Option.none<boolean>())),
        () => false,
      );
      const read = yield* Effect.result(readSignIn);
      if (read._tag === 'Failure') {
        // The protected store failed: the sign-in is kept and authenticated requests wait (adr-014 decision 1).
        if (Option.isSome(account))
          return yield* SubscriptionRef.set(view, {
            status: 'signed-in',
            environment,
            url,
            account: account.value,
            unreadable: true,
          });
        return yield* SubscriptionRef.set(view, {
          status: 'signed-out',
          environment,
          url,
          account,
          connected,
        });
      }
      const signIn = Option.map(read.success, ({ signIn }) => signIn);
      if (
        Option.isSome(signIn) &&
        Option.isSome(account) &&
        account.value.id === signIn.value.account
      )
        return yield* SubscriptionRef.set(view, {
          status: 'signed-in',
          environment,
          url,
          account: account.value,
          unreadable: false,
        });
      return yield* SubscriptionRef.set(view, {
        status: 'signed-out',
        environment,
        url,
        account,
        connected,
      });
    });

    const forget = Ref.set(loaded, Option.none());

    const current = Effect.gen(function* () {
      const read = yield* readSignIn.pipe(Effect.mapError(() => new CredentialUnavailable()));
      return Option.map(read, ({ server, signIn }) => ({ secret: signIn.secret, server }));
    });

    /**
     * Ends the active sign-in after a refusal of the credential it was sent under, keeping its account's copy
     * (adr-014 decision 12), and offers the prompt once for it. A refusal of an older credential, such as a session
     * renewed since, or a request sent before signing in again, changes nothing (adr-004 decision 13).
     * Neither does one from another server session, even for the same secret at the same address.
     */
    const signal = (sentUnder: Option.Option<IssuedCredential>) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (Option.isNone(sentUnder)) return;
          const read = Option.flatten(yield* Effect.option(readSignIn));
          if (Option.isNone(read)) return;
          const { environment, server, signIn } = read.value;
          if (server !== sentUnder.value.server) return;
          if (!sameSecret(sentUnder.value.secret, signIn.secret)) return;
          yield* environments.endSignIn(environment, signIn.id).pipe(Effect.ignore);
          yield* forget;
          yield* refreshView;
          // The server may have changed while the sign-in ended; its new sign-in is not the one refused.
          const now = yield* environments.activeSession;
          if (!Option.exists(now, (active) => active.server === server)) return;
          const first = yield* Ref.modify(offered, (was) => [
            !Option.contains(was, signIn.id),
            Option.some(signIn.id),
          ]);
          if (first) yield* SubscriptionRef.set(prompt, true);
        }),
      );

    /** Removes what a started sign-out leaves of the account but its sign-in. Returns whether there is one. */
    const clearSignedOut = (environment: EnvironmentKey) =>
      Effect.gen(function* () {
        const marker = yield* markerOf(environment).get(signOutKey);
        if (Option.isNone(marker)) return false;
        yield* environments.clearAccount({ environment, account: marker.value.account });
        yield* accountOf(environment).remove(accountKey);
        yield* draftOf(environment).remove(draftKey);
        return true;
      });

    /**
     * Finishes a started sign-out on the given server, if there is one (adr-014 decision 11). It waits for the server
     * to withdraw a pasted token.
     */
    const finishSignOut = ({ environment, server }: ActiveSession) =>
      Effect.gen(function* () {
        if (!(yield* clearSignedOut(environment))) return 'not-needed' as const;
        const signIn = yield* environments
          .signedIn(environment)
          .pipe(Effect.orElseSucceed(() => Option.none<SignIn>()));
        const withdrawal: Withdrawal = Option.isSome(signIn)
          ? signIn.value.kind === 'token'
            ? yield* withdraw({ secret: signIn.value.secret, server }).pipe(Effect.provide(client))
            : 'not-needed'
          : 'not-needed';
        if (Option.isSome(signIn)) yield* environments.endSignIn(environment, signIn.value.id);
        yield* markerOf(environment).remove(signOutKey);
        return withdrawal;
      });

    const signOutPostponed = (failure: StorageFailure | SecretFailure) =>
      Effect.logWarning('sign-out postponed', Cause.fail(failure));

    /**
     * Resumes at start a sign-out a restart interrupted. What is on the phone is removed at once; the rest waits for
     * the server, so it runs behind the first screen, holding the lock a new sign-in then waits for. It stays on the
     * server session of the start and stops with it, so a change of server never receives the token. What fails is
     * recorded, and the marker leaves it to the next start or sign-in.
     */
    const resumeSignOut = (active: ActiveSession) =>
      Effect.gen(function* () {
        if (!(yield* clearSignedOut(active.environment))) return;
        const finish = Effect.gen(function* () {
          // A sign-in that came first has finished the sign-out: this then finds none, and leaves the new sign-in.
          yield* finishSignOut(active);
          yield* forget;
          yield* refreshView;
        });
        yield* lock
          .withPermits(1)(finish)
          .pipe(Effect.catch(signOutPostponed), Effect.forkIn(active.server.scope));
      }).pipe(Effect.catch(signOutPostponed));

    const activeKey = Effect.map(
      activeServer,
      Option.map(({ key }) => key),
    );

    const renew = Effect.gen(function* () {
      const read = Option.flatten(yield* Effect.option(readSignIn));
      // Only a code session is renewed; a pasted token never is (adr-014 decision 5).
      if (Option.isNone(read) || read.value.signIn.kind !== 'session') return;
      const { environment, server, signIn } = read.value;
      const renewed = yield* renewSession({ secret: signIn.secret, server }).pipe(
        Effect.provide(client),
      );
      if (Option.isNone(renewed)) return;
      yield* lock
        .withPermits(1)(
          Effect.gen(function* () {
            if (yield* environments.renew(environment, signIn.id, renewed.value)) yield* forget;
          }),
        )
        .pipe(Effect.ignore);
    }).pipe(Effect.withSpan('session.renew'));

    // Start: show the session without waiting for the network, then renew it; and renew on each return to the app.
    const startedOn = yield* environments.activeSession;
    if (Option.isSome(startedOn)) yield* resumeSignOut(startedOn.value);
    yield* refreshView;
    yield* Effect.forkScoped(renew);
    // A change of server, as setup's Continue or forgetting a server makes, shows that server's session.
    yield* Effect.forkScoped(
      (yield* ServerService).sessions.pipe(
        Stream.drop(1),
        Stream.runForEach(() => Effect.andThen(forget, refreshView)),
      ),
    );
    yield* Effect.forkScoped(
      appMoves(signals.appPhases).pipe(
        Stream.filter((move) => move === 'return'),
        Stream.runForEach(() => Effect.andThen(forget, Effect.andThen(refreshView, renew))),
      ),
    );

    const session = Session.of({
      view: SubscriptionRef.changes(view),
      draft: Effect.gen(function* () {
        const key = yield* activeKey;
        if (Option.isNone(key)) return Option.none<Draft>();
        return yield* draftOf(key.value)
          .get(draftKey)
          .pipe(Effect.orElseSucceed(() => Option.none<Draft>()));
      }),
      saveDraft: (draft) =>
        Effect.gen(function* () {
          const key = yield* activeKey;
          if (Option.isSome(key)) yield* draftOf(key.value).set(draftKey, draft);
        }).pipe(Effect.ignore),
      complete: (secret, kind, account, issuer) =>
        lock
          .withPermits(1)(
            Effect.gen(function* () {
              const active = yield* environments.activeSession;
              if (Option.isNone(active) || active.value.server !== issuer) return 'stale' as const;
              const { environment } = active.value;
              yield* finishSignOut(active.value);
              const previous = yield* accountOf(environment).get(accountKey);
              // A different account sees nothing of the previous one (adr-014 decision 13).
              if (Option.isSome(previous) && previous.value.id !== account.id)
                yield* environments.clearAccount({ environment, account: previous.value.id });
              const saved = yield* environments.signIn(environment, secret, {
                kind,
                account: account.id,
              });
              if (Option.isNone(saved)) return 'stale' as const;
              yield* accountOf(environment).set(accountKey, {
                id: account.id,
                name: account.name,
                email: account.email,
              });
              yield* draftOf(environment).remove(draftKey);
              yield* settings.set(connectedKey, true);
              yield* Ref.set(offered, Option.none());
              yield* forget;
              yield* refreshView;
              return 'signed-in' as const;
            }),
          )
          .pipe(Effect.orDie, Effect.withSpan('session.complete')),
      signOut: lock
        .withPermits(1)(
          Effect.gen(function* () {
            const active = yield* environments.activeSession;
            if (Option.isNone(active)) return 'not-needed' as const;
            const { environment, server } = active.value;
            const account = yield* accountOf(environment).get(accountKey);
            const signIn = yield* environments
              .signedIn(environment)
              .pipe(Effect.orElseSucceed(() => Option.none<SignIn>()));
            const owner = Option.orElse(
              Option.map(account, ({ id }) => id),
              () => Option.map(signIn, ({ account }) => account),
            );
            if (Option.isNone(owner)) return 'not-needed' as const;
            // The marker first, so a restart finishes the job; then hidden at once from every screen.
            yield* markerOf(environment).set(signOutKey, { account: owner.value });
            yield* SubscriptionRef.set(view, signedOutOf(environment, server.url));
            const withdrawal = yield* finishSignOut(active.value);
            yield* forget;
            yield* refreshView;
            return withdrawal;
          }),
        )
        .pipe(Effect.orDie, Effect.withSpan('session.sign-out')),
      renew,
      prompt: SubscriptionRef.changes(prompt),
      openPrompt: SubscriptionRef.set(prompt, true),
      closePrompt: SubscriptionRef.set(prompt, false),
    });

    return Context.make(Session, session).pipe(
      Context.add(Credential, { current }),
      Context.add(RefusedCredential, { signal }),
    );
  }),
);
