import {
  Cause,
  Context,
  Data,
  Effect,
  Equal,
  Equivalence,
  Fiber,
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
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import { type Account, AccountId, renewSession } from '../client/account';
import {
  Credential,
  CredentialUnavailable,
  type IssuedCredential,
  RefusedCredential,
} from '../client/credential';
import { type Server, Server as ServerService, type ServerSession } from '../client/server';
import { appMoves, DeviceSignals } from '../client/signals';
import {
  type AccountOwner,
  type ActiveSession,
  Environments as EnvironmentsService,
  type SignIn,
  type SignInId,
  type SignInKind,
  type StagedServer,
} from './environment/environments';
import {
  type Environment,
  type EnvironmentKey,
  records,
  type StorageFailure,
} from './environment/record';
import type { SecretFailure } from './environment/secrets';
import { clearTypedAddress } from './typed-address';
import { withdraw } from './withdrawal';

/**
 * The account last signed in on a server, kept until sign-out so its copy can be restored (adr-014 decision 13). A
 * detail the server gave no value for is absent, as every one is in a record of a build that kept none.
 */
const AccountRecord = Schema.Struct({
  id: AccountId,
  name: Schema.String,
  email: Schema.String,
  /** The linked GitHub account's name. */
  github: Schema.optionalKey(Schema.String),
  /** When the account was made, as the server sent it. */
  created: Schema.optionalKey(Schema.String),
  /** What agents are told about the person. */
  about: Schema.optionalKey(Schema.String),
});
export type AccountRecord = typeof AccountRecord.Type;

/** A sign-out that has started and not finished; persisted first and cleared last (adr-014 decision 11). */
const SignOutMarker = Schema.Struct({ account: AccountId });

/**
 * The email and when a code was last asked for, or refused because of one just sent, kept per server until sign-in
 * succeeds (adr-014 decision 16). The phone stores that instant as epoch milliseconds. It also says that the person was
 * entering the code, so a start opens the code page; going back to the email clears it.
 */
const Draft = Schema.Struct({
  email: Schema.String,
  requestedAt: Schema.optionalKey(Schema.DateTimeUtcFromMillis),
});
export type Draft = typeof Draft.Type;

const accountKey = 'account';
const signOutKey = 'sign-out';
const draftKey = 'sign-in/draft';
/** App settings: set once the phone has signed in to its server, so a later start opens sign-in, not setup. */
const connectedKey = 'first-connection';
/**
 * App settings: the address of the server whose sign-out could not confirm that its token was withdrawn, or found a
 * sign-in it could not read, which may have been a token. It outlives that server, which is gone from the phone, until
 * the person dismisses the warning or chooses a server.
 */
const tokenMayWorkKey = 'token-may-work';

/**
 * What the screens show of the session on the active server. A view may be read after a change of server, so
 * `environment` says which server its account belongs to:
 * - `none`: no server is remembered, before the first one or after signing out; `tokenMayWork` is the address of the
 *   server where a token of the last sign-out may still work;
 * - `signing-out`: a sign-out has started and its sign-in may still be on the phone; it is no longer used. `stopped`
 *   when the phone refused a step, until a later try finishes it; otherwise it is still running;
 * - `signed-out`: nothing is signed in; `account` is the account whose copy stays readable after a refusal;
 * - `signed-in`: a sign-in is saved; `unreadable` when the protected store could not be read, which keeps it. `kind` is
 *   how it was made, none while it is unreadable.
 */
export type SessionView =
  | { readonly status: 'none'; readonly tokenMayWork: Option.Option<string> }
  | { readonly status: 'signing-out'; readonly url: string; readonly stopped: boolean }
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
      readonly kind: Option.Option<SignInKind>;
      readonly unreadable: boolean;
    };

/**
 * What the phone stores of the session, as `viewOf` needs it: with no server, only what the last sign-out left. A
 * started sign-out hides the rest, so nothing else is read then. `signIn` is `unreadable` when the phone failed to read
 * it; a flag it failed to read is unset.
 */
export type Stored =
  | { readonly server: undefined; readonly tokenMayWork: Option.Option<string> }
  | { readonly server: Environment; readonly signingOut: true; readonly stopped: boolean }
  | {
      readonly server: Environment;
      readonly signingOut: false;
      readonly account: Option.Option<AccountRecord>;
      readonly signIn: 'unreadable' | Option.Option<Pick<SignIn, 'account' | 'kind'>>;
      readonly connected: boolean;
    };

/** A sign-in counts only with the account it was saved for: requests and screens both go by this. */
const signInOf = <S extends Pick<SignIn, 'account'>>(
  account: Option.Option<AccountRecord>,
  signIn: Option.Option<S>,
) => Option.filter(signIn, (saved) => Option.exists(account, ({ id }) => id === saved.account));

/** What the screens show for what is stored. */
export const viewOf = (stored: Stored): SessionView => {
  if (stored.server === undefined) return { status: 'none', tokenMayWork: stored.tokenMayWork };
  const { key: environment, url } = stored.server;
  if (stored.signingOut) return { status: 'signing-out', url, stopped: stored.stopped };
  const { account, signIn, connected } = stored;
  // The protected store failed: the sign-in is kept and authenticated requests wait (adr-014 decision 1).
  const unreadable = signIn === 'unreadable';
  const usable = unreadable ? Option.none() : signInOf(account, signIn);
  if (Option.isSome(account) && (unreadable || Option.isSome(usable))) {
    const kind = Option.map(usable, (saved) => saved.kind);
    return { status: 'signed-in', environment, url, account: account.value, kind, unreadable };
  }
  return { status: 'signed-out', environment, url, account, connected };
};

/** The server a sign-in form signs in to: the active one, or the staged replacement it was opened for. */
export type SignInServer = 'active' | StagedServer;

/** A sign-in reply arrived for a server neither active nor staged any more: nothing was saved (adr-014 decision 14). */
export type Completion = 'signed-in' | 'stale';

type PhoneFailure = StorageFailure | SecretFailure;

/** The sign-out could not be recorded on the phone, so nothing changed: the account is still signed in. */
export class SignOutNotStarted extends Data.TaggedError('SignOutNotStarted')<{
  readonly cause: PhoneFailure;
}> {}

/**
 * The sign-out started and the phone failed before it ended: the sign-in may still be stored, and is no longer used.
 * It resumes on the next start, on a return to the app, or when asked again.
 */
export class SignOutUnfinished extends Data.TaggedError('SignOutUnfinished')<{
  readonly cause: PhoneFailure;
}> {}

/** The server accepted a sign-in that the phone could not save. */
export class SignInNotSaved extends Data.TaggedError('SignInNotSaved')<{
  readonly cause: PhoneFailure;
  /** Saves it again without asking the server, which takes a code once; only on the server that accepted it. */
  readonly retry: Effect.Effect<Completion, SignInNotSaved>;
}> {}

export class Session extends Context.Service<
  Session,
  {
    /** The session now, then every change. */
    readonly view: Stream.Stream<SessionView>;
    /** The sign-in draft kept for a server. */
    readonly draft: (on: SignInServer) => Effect.Effect<Option.Option<Draft>>;
    /** Keeps the email and when its code was asked for; never the code (adr-014 decision 16). */
    readonly saveDraft: (on: SignInServer, draft: Draft) => Effect.Effect<void>;
    /**
     * Saves a sign-in on the server session `issuer`, where the credential was accepted, for the account the server
     * named. An interrupted sign-out there is finished first, which removes the server, so the reply is then stale.
     * Data of a different account stored on this server is removed first (adr-014 decisions 1, 11 and 13). Once the
     * server has changed the reply is stale, even when the new server has the same address.
     *
     * Accepted on the staged replacement's session, the sign-in is saved in one step with the change of server: until
     * then the active server, its sign-in and its data are as they were (adr-014 decision 8).
     */
    readonly complete: (
      secret: Redacted.Redacted<string>,
      kind: SignInKind,
      account: Account,
      issuer: ServerSession,
    ) => Effect.Effect<Completion, SignInNotSaved>;
    /**
     * Saves the account as the server has it now, read for `of`. Returns whether it is saved: not when the reply is of
     * another account, or when the account was signed out, cleared or left for another server since (adr-014 decisions
     * 13 and 14). It signs nothing in.
     */
    readonly saveAccount: (
      of: AccountOwner & { readonly generation: number },
      account: Account,
    ) => Effect.Effect<boolean, StorageFailure>;
    /**
     * Signs out and removes the server with everything loaded from it, or finishes a sign-out that could not end
     * (adr-014 decision 11). Success means that neither is on the phone any more, at most a record that a next start
     * removes; the view then says whether the token may still work. It goes on when the caller leaves.
     */
    readonly signOut: Effect.Effect<void, SignOutNotStarted | SignOutUnfinished>;
    /** Forgets the warning of the last sign-out, that its token may still work. */
    readonly forgetTokenWarning: Effect.Effect<void, StorageFailure>;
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

/**
 * The sign-in of a server as last read from the protected store, kept in memory: none when signed out. Every change of
 * the session starts a new generation, so a read that began before it is never kept or shown.
 */
interface Loaded {
  readonly generation: number;
  readonly read: Option.Option<{
    readonly environment: EnvironmentKey;
    readonly signIn: Option.Option<SignIn>;
  }>;
}

const sameSecret = Redacted.makeEquivalence(Equivalence.String);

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
    const scope = yield* Effect.scope;
    const settings = records(store, Schema.Boolean);
    const addresses = records(store, Schema.String);
    const lock = Semaphore.makeUnsafe(1);

    // The sign-in last read from the protected store, for the server it belongs to; read again after each change.
    const loaded = yield* Ref.make<Loaded>({ generation: 0, read: Option.none() });
    const view = yield* SubscriptionRef.make<SessionView>({
      status: 'none',
      tokenMayWork: Option.none(),
    });
    const prompt = yield* SubscriptionRef.make(false);
    // The sign-in whose refusal already offered the prompt: it is offered once (prd-007, "Refresh and recover").
    const offered = yield* Ref.make(Option.none<SignInId>());

    const accountOf = (environment: EnvironmentKey) =>
      environments.records({ environment }, AccountRecord);
    const markerOf = (environment: EnvironmentKey) =>
      environments.records({ environment }, SignOutMarker);
    const draftOf = (environment: EnvironmentKey) => environments.records({ environment }, Draft);

    // The server whose sign-out the phone stopped, until a later try finishes it.
    const stopped = yield* Ref.make(Option.none<EnvironmentKey>());
    const isStopped = (environment: EnvironmentKey) =>
      Effect.map(Ref.get(stopped), Option.contains(environment));
    const stopOnFailure =
      (environment: EnvironmentKey) =>
      <A>(step: Effect.Effect<A, PhoneFailure>) =>
        Effect.tapError(step, () => Ref.set(stopped, Option.some(environment)));

    const activeServer = environments.active;

    /**
     * The sign-in a server's requests may use. A started sign-out ends its use at once, and a save counts only once its
     * account is stored too, so what is used and what the screens show never differ after a restart.
     */
    const usableSignIn = (environment: EnvironmentKey) =>
      Effect.gen(function* () {
        if (Option.isSome(yield* markerOf(environment).get(signOutKey))) return Option.none();
        const account = yield* accountOf(environment).get(accountKey);
        if (Option.isNone(account)) return Option.none();
        const signIn = yield* environments.signedIn(environment);
        return signInOf(account, signIn);
      });

    /**
     * Reads the sign-in of the active server, with the server and the session on it that it belongs to: none when
     * signed out. It is read from memory once read, a signed-out server included; a failed read is kept for the next
     * try. A read overtaken by a change of the session, such as a sign-out, is made again; one overtaken by a change of
     * server is not, so its request ends with the server it was for.
     */
    const readSignIn: Effect.Effect<
      Option.Option<ActiveSession & { readonly signIn: SignIn }>,
      PhoneFailure
    > = Effect.gen(function* () {
      const active = yield* environments.activeSession;
      if (Option.isNone(active)) return Option.none();
      // Taken before the read of the protected store, which may outlast a change of server.
      const { environment, server } = active.value;
      const { generation, read } = yield* Ref.get(loaded);
      if (Option.isSome(read) && read.value.environment === environment)
        return Option.map(read.value.signIn, (signIn) => ({ environment, server, signIn }));
      const signIn = yield* usableSignIn(environment);
      const kept = yield* Ref.modify(loaded, (now): [boolean, Loaded] =>
        now.generation === generation
          ? [true, { generation, read: Option.some({ environment, signIn }) }]
          : [false, now],
      );
      if (!kept) {
        const now = yield* environments.activeSession;
        if (Option.exists(now, (active) => active.server === server)) return yield* readSignIn;
      }
      return Option.map(signIn, (signIn) => ({ environment, server, signIn }));
    });

    /**
     * Reads what `viewOf` decides on; a failed read never fails it. The sign-out marker comes first: once a sign-out has
     * started, the protected store is not read.
     */
    const readStored: Effect.Effect<Stored> = Effect.gen(function* () {
      const active = yield* activeServer;
      if (Option.isNone(active)) {
        const tokenMayWork = yield* addresses
          .get(tokenMayWorkKey)
          .pipe(Effect.orElseSucceed(() => Option.none<string>()));
        return { server: undefined, tokenMayWork };
      }
      const server = active.value;
      const marker = yield* Effect.option(markerOf(server.key).get(signOutKey));
      if (Option.isSome(Option.flatten(marker)))
        return { server, signingOut: true, stopped: yield* isStopped(server.key) };
      const account = yield* accountOf(server.key)
        .get(accountKey)
        .pipe(Effect.orElseSucceed(() => Option.none<AccountRecord>()));
      const read = yield* Effect.result(readSignIn);
      const connected = yield* settings.get(connectedKey).pipe(
        Effect.map(Option.getOrElse(() => false)),
        Effect.orElseSucceed(() => false),
      );
      return {
        server,
        signingOut: false,
        account,
        signIn:
          read._tag === 'Failure' ? 'unreadable' : Option.map(read.success, ({ signIn }) => signIn),
        connected,
      };
    });

    /** Shows what storage says. If the session changed while it was read, it is read again and never shown. */
    const refreshView: Effect.Effect<void> = Effect.gen(function* () {
      const { generation } = yield* Ref.get(loaded);
      const next = viewOf(yield* readStored);
      const shown = yield* SubscriptionRef.modifyEffect(view, (before) =>
        Effect.map(Ref.get(loaded), (now): [boolean, SessionView] =>
          now.generation === generation ? [true, next] : [false, before],
        ),
      );
      if (!shown) yield* refreshView;
    });

    /** Starts a new generation: the sign-in is read again, and reads already running are not used. */
    const forget = Ref.update(
      loaded,
      ({ generation }): Loaded => ({ generation: generation + 1, read: Option.none() }),
    );

    const current = Effect.gen(function* () {
      const read = yield* readSignIn.pipe(Effect.mapError(() => new CredentialUnavailable()));
      // The protected store answers again: the screens stop saying that the sign-in cannot be read.
      const shown = yield* SubscriptionRef.get(view);
      if (shown.status === 'signed-in' && shown.unreadable) yield* refreshView;
      return Option.map(read, ({ server, signIn }) => ({ secret: signIn.secret, server }));
    });

    /**
     * Ends the active sign-in after a refusal of the credential it was sent under, keeping its account's copy
     * (adr-014 decision 12), and offers the prompt once for it. A refusal of an older credential, such as a session
     * renewed since, or a request sent before signing in again, changes nothing (adr-004 decision 13).
     * Neither does one from another server session, even for the same secret at the same address.
     *
     * Showing the end closes the live connection, which may be the caller, so what follows the lock is not
     * interruptible. The wait for the lock is: a sign-out holds it while the server answers, and must not hold up that close.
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
        }).pipe(Effect.uninterruptible),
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
     * to withdraw a pasted token. The server goes last, and the marker with it, so a failure of any step leaves the rest
     * to a later try. An unconfirmed withdrawal, or a sign-in that cannot be read and may have been a token, is recorded
     * before the sign-in is removed, so a restart in between still warns.
     */
    const finishSignOut = ({ environment, server }: ActiveSession) =>
      Effect.gen(function* () {
        if (!(yield* clearSignedOut(environment))) return;
        const signIn = yield* environments.signedIn(environment);
        if (Option.isSome(signIn)) {
          if (signIn.value.kind === 'token') {
            const withdrawal = yield* withdraw({ secret: signIn.value.secret, server }).pipe(
              Effect.provide(client),
            );
            if (withdrawal === 'unconfirmed') yield* addresses.set(tokenMayWorkKey, server.url);
            else yield* addresses.remove(tokenMayWorkKey);
          }
        } else if (yield* environments.mayHaveLostToken(environment)) {
          yield* addresses.set(tokenMayWorkKey, server.url);
        }
        yield* environments.removeSignIn(environment);
        // What follows is a first connection. Before the server goes, while the marker still covers a restart.
        yield* settings.remove(connectedKey);
        yield* environments.forget(environment);
        yield* Ref.set(stopped, Option.none());
      }).pipe(stopOnFailure(environment));

    const signOutPostponed = (failure: StorageFailure | SecretFailure) =>
      Effect.logWarning('sign-out postponed', Cause.fail(failure));

    const keyOf = (on: SignInServer) =>
      on === 'active'
        ? Effect.map(
            activeServer,
            Option.map(({ key }) => key),
          )
        : Effect.succeed(Option.some(on.environment.key));

    /**
     * Resumes a sign-out an earlier run or try left, on a start and on a return to the app. What is on the phone is
     * removed at once; the rest waits for the server, so it runs behind the first screen. It is not in the server's
     * scope, which it ends itself. What fails is recorded and shown, and the marker leaves it to the next try.
     */
    const resumeSignOut = Effect.gen(function* () {
      const active = yield* environments.activeSession;
      if (Option.isNone(active)) return;
      const { environment } = active.value;
      const cleared = clearSignedOut(environment).pipe(stopOnFailure(environment));
      if (!(yield* lock.withPermits(1)(cleared))) return;
      const finish = Effect.gen(function* () {
        yield* finishSignOut(active.value).pipe(Effect.catch(signOutPostponed));
        yield* forget;
        yield* refreshView;
      });
      yield* lock.withPermits(1)(finish).pipe(Effect.forkIn(scope));
    }).pipe(Effect.catch(signOutPostponed));

    /** Records a sign-out on the phone, unless one is already recorded. Returns whether there is one to finish. */
    const markSignOut = (environment: EnvironmentKey) =>
      Effect.gen(function* () {
        if (Option.isSome(yield* markerOf(environment).get(signOutKey))) return true;
        const account = yield* accountOf(environment).get(accountKey);
        const owner = Option.isSome(account)
          ? Option.some(account.value.id)
          : Option.map(yield* environments.signedIn(environment), ({ account }) => account);
        if (Option.isNone(owner)) return false;
        yield* markerOf(environment).set(signOutKey, { account: owner.value });
        return true;
      });

    const signOut = lock
      .withPermits(1)(
        Effect.gen(function* () {
          const active = yield* environments.activeSession;
          if (Option.isNone(active)) return;
          const { environment, server } = active.value;
          // The marker first, so a restart finishes the job; then hidden at once from every screen.
          const marked = yield* markSignOut(environment).pipe(
            Effect.mapError((cause) => new SignOutNotStarted({ cause })),
          );
          if (!marked) return;
          yield* forget;
          // Not read back: a phone that fails to read the marker it just wrote would show the account again.
          const started: Stored = {
            server: { key: environment, url: server.url },
            signingOut: true,
            stopped: yield* isStopped(environment),
          };
          yield* SubscriptionRef.set(view, viewOf(started));
          yield* finishSignOut(active.value).pipe(
            Effect.mapError((cause) => new SignOutUnfinished({ cause })),
            Effect.ensuring(Effect.andThen(forget, refreshView)),
          );
        }),
      )
      .pipe(Effect.withSpan('session.sign-out'));

    /** Work that follows a saved sign-in: its failure is recorded and leaves the sign-in saved. */
    const afterSaving = (work: Effect.Effect<void, StorageFailure>) =>
      work.pipe(
        Effect.catchCause((cause) => Effect.logWarning('sign-in housekeeping failed', cause)),
      );

    /** What a saved sign-in no longer needs, and that this phone has signed in. */
    const settle = (environment: EnvironmentKey) =>
      Effect.gen(function* () {
        yield* afterSaving(draftOf(environment).remove(draftKey));
        yield* afterSaving(addresses.remove(tokenMayWorkKey));
        yield* afterSaving(settings.set(connectedKey, true));
        // An address typed and left on the way here would be filled in again after signing out.
        yield* afterSaving(
          clearTypedAddress.pipe(Effect.provideService(KeyValueStore.KeyValueStore, store)),
        );
        yield* Ref.set(offered, Option.none());
      });

    /** What is kept of an account. Its picture's address is kept only with the image (adr-019 decision 13). */
    const recordOf = (account: Account): AccountRecord => {
      const { id, name, email } = account;
      const github = account.github_login?.trim();
      const created = account.created_at?.trim();
      const about = account.profile_description?.trim();
      return {
        id,
        name,
        email,
        ...(github ? { github } : {}),
        ...(created ? { created } : {}),
        ...(about ? { about } : {}),
      };
    };

    const saveAccount: Session['Service']['saveAccount'] = (of, account) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const { environment, generation } = of;
          if (account.id !== of.account) return false;
          const active = yield* activeServer;
          if (!Option.exists(active, ({ key }) => key === environment)) return false;
          // A started sign-out may not have removed the account yet.
          if (Option.isSome(yield* markerOf(environment).get(signOutKey))) return false;
          if (!Option.contains(yield* environments.generation(of), generation)) return false;
          const saved = yield* accountOf(environment).get(accountKey);
          if (Option.isNone(saved) || saved.value.id !== account.id) return false;
          const record = recordOf(account);
          if (Equal.equals(saved.value, record)) return true;
          yield* accountOf(environment).set(accountKey, record);
          // A refresh of the view already running may have read the old account: this makes it read again.
          yield* forget;
          yield* refreshView;
          return true;
        }).pipe(Effect.uninterruptible),
      );

    /** Saves a sign-in on the active server. */
    const completeActive = (
      secret: Redacted.Redacted<string>,
      kind: SignInKind,
      account: Account,
      issuer: ServerSession,
    ): Effect.Effect<Completion, PhoneFailure> =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const active = yield* environments.activeSession;
          if (Option.isNone(active) || active.value.server !== issuer) return 'stale' as const;
          const { environment } = active.value;
          // One left unfinished here ends first, and removes this server: nothing below is then saved.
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
          // The write that completes the sign-in. Failed, the secret is not left behind if the phone allows it.
          yield* accountOf(environment)
            .set(accountKey, recordOf(account))
            .pipe(
              Effect.tapError(() =>
                Effect.ignore(environments.endSignIn(environment, saved.value)),
              ),
            );
          yield* settle(environment);
          return 'signed-in' as const;
        }).pipe(Effect.ensuring(Effect.andThen(forget, refreshView))),
      );

    // One replacement completes at a time. Not under `lock`: a sign-out of the old server may hold that while it waits
    // for a server that is gone, which is a reason to change server.
    const replacing = Semaphore.makeUnsafe(1);

    /**
     * Saves a sign-in on the staged replacement and makes it the active server. Its account is stored first, where
     * nothing reads it yet, so the one write that switches servers finds the sign-in whole.
     */
    const completeReplacement = (
      secret: Redacted.Redacted<string>,
      kind: SignInKind,
      account: Account,
      issuer: ServerSession,
    ): Effect.Effect<Completion, PhoneFailure> =>
      replacing.withPermits(1)(
        Effect.gen(function* () {
          const staged = yield* environments.staged;
          if (Option.isNone(staged) || staged.value.server !== issuer) return 'stale' as const;
          const { key } = staged.value.environment;
          yield* accountOf(key).set(accountKey, recordOf(account));
          const details = { kind, account: account.id };
          if (!(yield* environments.commitSignedIn(issuer, secret, details)))
            return 'stale' as const;
          yield* settle(key);
          yield* Effect.andThen(forget, refreshView);
          return 'signed-in' as const;
        }),
      );

    /** Saves an accepted sign-in on the server session that accepted it, and on no other; so does its retry. */
    const complete: Session['Service']['complete'] = (secret, kind, account, issuer) =>
      Effect.gen(function* () {
        const staged = yield* environments.staged;
        const onStaged = Option.exists(staged, ({ server }) => server === issuer);
        const save = onStaged ? completeReplacement : completeActive;
        return yield* save(secret, kind, account, issuer);
      }).pipe(
        Effect.mapError(
          (cause) => new SignInNotSaved({ cause, retry: complete(secret, kind, account, issuer) }),
        ),
        Effect.withSpan('session.complete'),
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

    const server = yield* ServerService;
    // Taken before the session is first read, so a server chosen while that read runs is not mistaken for this one.
    const startedOn = yield* server.current;
    // Start: show the session without waiting for the network, then renew it; and renew on each return to the app.
    yield* resumeSignOut;
    yield* refreshView;
    yield* Effect.forkScoped(renew);
    // A change of server, as setup's Continue or forgetting a server makes, shows that server's session.
    yield* Effect.forkScoped(
      server.sessions.pipe(
        Stream.dropWhile((session) => session === startedOn),
        Stream.runForEach(() => Effect.andThen(forget, refreshView)),
      ),
    );
    yield* Effect.forkScoped(
      appMoves(signals.appPhases).pipe(
        Stream.filter((move) => move === 'return'),
        Stream.runForEach(() =>
          Effect.gen(function* () {
            yield* resumeSignOut;
            yield* forget;
            yield* refreshView;
            yield* renew;
          }),
        ),
      ),
    );

    const session = Session.of({
      view: SubscriptionRef.changes(view),
      draft: (on) =>
        Effect.gen(function* () {
          const key = yield* keyOf(on);
          if (Option.isNone(key)) return Option.none<Draft>();
          return yield* draftOf(key.value)
            .get(draftKey)
            .pipe(Effect.orElseSucceed(() => Option.none<Draft>()));
        }),
      saveDraft: (on, draft) =>
        Effect.gen(function* () {
          const key = yield* keyOf(on);
          if (Option.isSome(key)) yield* draftOf(key.value).set(draftKey, draft);
        }).pipe(Effect.ignore),
      complete,
      saveAccount,
      // In the service's scope, so leaving the screen never stops a sign-out halfway.
      signOut: Effect.flatMap(Effect.forkIn(signOut, scope), Fiber.join),
      forgetTokenWarning: Effect.gen(function* () {
        yield* addresses.remove(tokenMayWorkKey);
        yield* refreshView;
      }),
      renew,
      prompt: SubscriptionRef.changes(prompt),
      openPrompt: SubscriptionRef.set(prompt, true),
      // Synchronous up to its write: the prompt's screen runs it while unmounting, when an asynchronous step may never
      // continue. The prompt would stay open with no screen, and "Sign in again" would stop opening it.
      closePrompt: SubscriptionRef.set(prompt, false),
    });

    return Context.make(Session, session).pipe(
      Context.add(Credential, { current }),
      Context.add(RefusedCredential, { signal }),
    );
  }),
);
