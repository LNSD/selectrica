import {
  Cause,
  Context,
  Data,
  Effect,
  Layer,
  Option,
  type Redacted,
  Ref,
  Schema,
  Semaphore,
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import type { AccountId } from '../../client/account';
import { cloudUrl, Server, type ServerSession } from '../../client/server';
import { randomHex } from '../../client/transport';
import type { WorkspaceId } from '../../client/workspaces';
import { credentialsIn, type SecretName, type SignInDetails } from './credentials';
import {
  clearEnvironment,
  Environment,
  EnvironmentKey,
  environmentPrefix,
  type Records,
  records,
  StorageFailure,
  storageSpan,
} from './record';
import { type SecretFailure, SecretStore } from './secrets';

export type { SignInDetails, SignInKind } from './credentials';

/**
 * What stored data belongs to (adr-014 decisions 10 and 14): a server, then an account on it, then a workspace of
 * that account. Two servers or accounts whose workspaces share IDs never share a copy.
 */
export interface Stamp {
  readonly environment: EnvironmentKey;
  readonly account?: { readonly id: AccountId; readonly workspace?: WorkspaceId };
}

/** An account on a server, which owns what is stored for it. */
export interface AccountOwner {
  readonly environment: EnvironmentKey;
  readonly account: AccountId;
}

/** A workspace of an account on a server. The same workspace ID under another account or server is another owner. */
export interface WorkspaceOwner extends AccountOwner {
  readonly workspace: WorkspaceId;
}

/** A sign-in on a server and its credential, read from the protected store. */
export interface SignIn extends SignInDetails {
  readonly id: string;
  readonly secret: Redacted.Redacted<string>;
}

/** The active server with the client's session on it, read together. */
export interface ActiveSession {
  readonly environment: EnvironmentKey;
  readonly server: ServerSession;
}

/** `commit` was called with no replacement staged. */
export class NothingStaged extends Data.TaggedError('NothingStaged') {}

/**
 * The active server, its staged replacement and their sign-ins (adr-014 decisions 1, 6, 8 and 9). It is the only
 * place the app's server is chosen: it points the client's `Server` at the active one, and `Server` keeps only the
 * address and the scope of the requests made against it.
 *
 * It alone holds the lock and decides the order of writes and what a restart recovers, for the servers and their
 * sign-ins together, because a change of server retires its sign-in too. `credentials.ts` only says where a sign-in
 * is stored.
 */
export class Environments extends Context.Service<
  Environments,
  {
    readonly active: Effect.Effect<Option.Option<Environment>>;
    /**
     * The active server and the client's session on it, never one of each side of a change of server: it waits for a
     * change under way to finish. What is read for the server is sent on this session only.
     */
    readonly activeSession: Effect.Effect<Option.Option<ActiveSession>>;
    readonly pending: Effect.Effect<Option.Option<Environment>>;
    /** Stages a replacement under a new key; an earlier staged one is discarded. The active server is untouched. */
    readonly stage: (url: string) => Effect.Effect<Environment, StorageFailure>;
    /**
     * Cancel or failure: removes only the staged replacement and its data. It fails while data is left to remove; asked
     * again, it goes on.
     */
    readonly discard: Effect.Effect<void, StorageFailure>;
    /**
     * Makes the staged replacement active in one write and stops the old server's requests. It fails only when nothing
     * changed: removing the old server's data follows, and what that leaves is removed by the next change or start.
     */
    readonly commit: Effect.Effect<Environment, StorageFailure | NothingStaged>;
    /**
     * Removes the active server and everything stored under it, and stops its requests. It fails while data is left to
     * remove; asked again, it goes on.
     */
    readonly forget: Effect.Effect<void, StorageFailure>;
    /**
     * Saves a new sign-in on a server: the secret first, then its reference; the previous secret is then removed
     * (decision 1). Returns the sign-in's ID, or none when the server is neither active nor staged, as for a late
     * reply after a change of server; nothing is then saved.
     */
    readonly signIn: (
      environment: EnvironmentKey,
      secret: Redacted.Redacted<string>,
      details: SignInDetails,
    ) => Effect.Effect<Option.Option<string>, StorageFailure | SecretFailure>;
    /**
     * Replaces the secret of a renewed session, only while `signIn` is still the server's sign-in; the sign-in keeps
     * its ID (adr-014 decisions 3 and 14). Returns whether it was saved.
     */
    readonly renew: (
      environment: EnvironmentKey,
      signIn: string,
      secret: Redacted.Redacted<string>,
    ) => Effect.Effect<boolean, StorageFailure | SecretFailure>;
    /**
     * Ends `signIn`, if it is still the server's sign-in: its reference first, so it is never read again, then its
     * secret (adr-014 decisions 11 and 12). Data stored under its account stays. Returns whether it was ended.
     */
    readonly endSignIn: (
      environment: EnvironmentKey,
      signIn: string,
    ) => Effect.Effect<boolean, StorageFailure | SecretFailure>;
    /** Removes everything stored for an account on a server (adr-014 decisions 11 and 13). */
    readonly clearAccount: (owner: AccountOwner) => Effect.Effect<void, StorageFailure>;
    /** Removes everything stored for one workspace of an account, once it is no longer listed (adr-014 decision 10). */
    readonly clearWorkspace: (owner: WorkspaceOwner) => Effect.Effect<void, StorageFailure>;
    /**
     * The server's sign-in: none when signed out or when its secret is missing, which opens signed-out recovery. A
     * failed read of the protected store fails and leaves the sign-in saved; the caller shows dated data, withholds
     * authenticated calls and retries on start or return (decision 1).
     */
    readonly signedIn: (
      environment: EnvironmentKey,
    ) => Effect.Effect<Option.Option<SignIn>, StorageFailure | SecretFailure>;
    /**
     * Versioned records of one schema, filed under the stamp (decision 17). A write for a server that is neither
     * active nor staged is dropped, so a retired server's data never comes back (decisions 9 and 14).
     */
    readonly records: <A, I>(stamp: Stamp, schema: Schema.Codec<A, I>) => Records<A>;
    /**
     * The value, unless its server is neither active nor staged by the time it arrives. Only the server is compared;
     * the sign-in and workspace comparisons of decision 14 come with sign-in.
     */
    readonly keepIfActiveOrStaged: <A>(
      environment: EnvironmentKey,
      value: A,
    ) => Effect.Effect<Option.Option<A>>;
  }
>()('environment/Environments') {}

/** Which server is active and which is staged, and which retired keys still hold data: one record, one write. */
const Index = Schema.Struct({
  active: Schema.OptionFromNullOr(Environment),
  pending: Schema.OptionFromNullOr(Environment),
  retiring: Schema.Array(EnvironmentKey),
});
type Index = typeof Index.Type;

const emptyIndex: Index = { active: Option.none(), pending: Option.none(), retiring: [] };
const indexKey = 'environments';

// Both forms of a stamp's prefix come from here, so an ID added to one is masked in the other.
const prefixWith = (issuedId: (id: string) => string, { environment, account }: Stamp) =>
  environmentPrefix(environment) +
  (account === undefined ? '' : `account/${issuedId(account.id)}/`) +
  (account?.workspace === undefined ? '' : `workspace/${issuedId(account.workspace)}/`);

const stampPrefix = (stamp: Stamp) => prefixWith((id) => id, stamp);

/** The prefix as a trace may hold it: `*` stands for each ID the server issued. */
const stampLabel = (stamp: Stamp) => prefixWith(() => '*', stamp);

const storageFailure = (cause: unknown) => new StorageFailure({ cause });

const retiringWith = (current: Index, environment: Option.Option<Environment>) =>
  Option.match(environment, {
    onNone: () => current.retiring,
    onSome: ({ key }) => [...current.retiring, key],
  });

/**
 * Reads the stored index, finishes any cleanup a restart interrupted, discards orphaned secrets (decisions 1 and 9)
 * and points `Server` at the active server. A staged replacement survives the restart so its sign-in can resume
 * (decision 8). Only an index that cannot be read fails the start: nothing is then known of the servers, and starting
 * with none would replace them. Cleanup that fails waits for the next change or start.
 */
export const layer = Layer.effect(
  Environments,
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const credentials = credentialsIn(store, yield* SecretStore);
    const server = yield* Server;
    const lock = Semaphore.makeUnsafe(1);
    const indexRecord = records(store, Index);
    const index = yield* Ref.make(
      Option.getOrElse(yield* indexRecord.get(indexKey), () => emptyIndex),
    );

    // The stored index and the one in memory change together: an interruption waits until both have.
    const save = (next: Index) =>
      Effect.uninterruptible(Effect.andThen(indexRecord.set(indexKey, next), Ref.set(index, next)));

    // Moves the client with the index, so an interruption never leaves it on a server that is no longer active.
    // The move closes the previous server's scope, which interrupts its requests (adr-004 decision 6).
    const saveAndMove = (next: Index, url: string) =>
      Effect.uninterruptible(Effect.andThen(save(next), server.change(url)));

    // Cleanup that a change already made, or a start, does not depend on. Its failure is recorded and fails neither;
    // what is left is still listed, or is still an orphan, so the next change or start tries again.
    const orPostpone = (cleanup: Effect.Effect<void, StorageFailure | SecretFailure>) =>
      cleanup.pipe(
        Effect.catch((failure) => Effect.logWarning('cleanup postponed', Cause.fail(failure))),
      );

    const clear = (stamp: Stamp) =>
      store
        .clearPrefix(stampPrefix(stamp))
        .pipe(Effect.mapError(storageFailure), storageSpan('storage.clear', stampLabel(stamp)));

    // Removes every secret no active or staged sign-in refers to.
    const discardOrphans = Effect.gen(function* () {
      const current = yield* Ref.get(index);
      const kept: Array<SecretName> = [];
      for (const environment of [current.active, current.pending]) {
        if (Option.isNone(environment)) continue;
        const { key } = environment.value;
        const reference = yield* credentials.reference(key);
        if (Option.isSome(reference)) kept.push({ environment: key, signIn: reference.value.id });
      }
      yield* credentials.removeSecretsExcept(kept);
    });

    // Removes retired keys' secrets, which are orphans by now, then their data, then drops them from the index. The
    // index is written last, so an interruption leaves them listed and the next start finishes the job. It fails
    // while a retired key still holds data.
    const cleanUp = Effect.gen(function* () {
      yield* orPostpone(discardOrphans);
      const current = yield* Ref.get(index);
      if (current.retiring.length > 0) {
        for (const key of current.retiring) yield* clearEnvironment(store, key);
        yield* save({ ...current, retiring: [] });
      }
    });

    yield* orPostpone(cleanUp);
    const startedOn = (yield* Ref.get(index)).active;
    if (Option.isSome(startedOn)) yield* server.change(startedOn.value.url);

    const isActiveOrStaged = (key: EnvironmentKey, current: Index) =>
      Option.exists(current.active, (environment) => environment.key === key) ||
      Option.exists(current.pending, (environment) => environment.key === key);

    return Environments.of({
      active: Effect.map(Ref.get(index), (current) => current.active),
      activeSession: lock.withPermits(1)(
        Effect.gen(function* () {
          const { active } = yield* Ref.get(index);
          const session = yield* server.current;
          return Option.map(active, ({ key }) => ({ environment: key, server: session }));
        }),
      ),
      pending: Effect.map(Ref.get(index), (current) => current.pending),
      stage: (url) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* Ref.get(index);
            const environment: Environment = { key: EnvironmentKey.make(yield* randomHex), url };
            yield* save({
              ...current,
              pending: Option.some(environment),
              retiring: retiringWith(current, current.pending),
            });
            yield* orPostpone(cleanUp);
            return environment;
          }),
        ),
      discard: lock.withPermits(1)(
        Effect.gen(function* () {
          const current = yield* Ref.get(index);
          if (Option.isSome(current.pending))
            yield* save({
              ...current,
              pending: Option.none(),
              retiring: retiringWith(current, current.pending),
            });
          yield* cleanUp;
        }),
      ),
      commit: lock.withPermits(1)(
        Effect.gen(function* () {
          const current = yield* Ref.get(index);
          if (Option.isNone(current.pending)) return yield* new NothingStaged();
          const next = current.pending.value;
          // The one write that switches servers: the replacement becomes active and the old key is retired.
          yield* saveAndMove(
            {
              active: Option.some(next),
              pending: Option.none(),
              retiring: retiringWith(current, current.active),
            },
            next.url,
          );
          yield* orPostpone(cleanUp);
          return next;
        }),
      ),
      forget: lock.withPermits(1)(
        Effect.gen(function* () {
          const current = yield* Ref.get(index);
          // The client then points where a fresh start would.
          if (Option.isSome(current.active))
            yield* saveAndMove(
              {
                ...current,
                active: Option.none(),
                retiring: retiringWith(current, current.active),
              },
              cloudUrl,
            );
          yield* cleanUp;
        }),
      ),
      signIn: (environment, secret, details) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (!isActiveOrStaged(environment, yield* Ref.get(index))) return Option.none();
            const id = yield* randomHex;
            yield* credentials.setSecret({ environment, signIn: id }, secret);
            yield* credentials.setReference(environment, { id, ...details });
            yield* orPostpone(discardOrphans);
            return Option.some(id);
          }),
        ),
      renew: (environment, signIn, secret) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (!isActiveOrStaged(environment, yield* Ref.get(index))) return false;
            const reference = yield* credentials.reference(environment);
            if (!Option.exists(reference, ({ id }) => id === signIn)) return false;
            yield* credentials.setSecret({ environment, signIn }, secret);
            return true;
          }),
        ),
      endSignIn: (environment, signIn) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const reference = yield* credentials.reference(environment);
            if (!Option.exists(reference, ({ id }) => id === signIn)) return false;
            yield* credentials.removeReference(environment);
            yield* credentials.removeSecret({ environment, signIn });
            return true;
          }),
        ),
      clearAccount: ({ environment, account }) => clear({ environment, account: { id: account } }),
      clearWorkspace: ({ environment, account, workspace }) =>
        clear({ environment, account: { id: account, workspace } }),
      signedIn: (environment) =>
        Effect.gen(function* () {
          const reference = yield* credentials.reference(environment);
          if (Option.isNone(reference)) return Option.none();
          const { id, kind, account } = reference.value;
          if (kind === undefined || account === undefined) return Option.none();
          const secret = yield* credentials.secret({ environment, signIn: id });
          return Option.map(secret, (value): SignIn => ({ id, kind, account, secret: value }));
        }),
      records: (stamp, schema) => {
        const filed = records(KeyValueStore.prefix(store, stampPrefix(stamp)), schema);
        return {
          ...filed,
          // Under the lock, so a change of server cannot land between the check and the write.
          set: (key, value) =>
            lock.withPermits(1)(
              Effect.gen(function* () {
                if (isActiveOrStaged(stamp.environment, yield* Ref.get(index)))
                  yield* filed.set(key, value);
              }),
            ),
        };
      },
      keepIfActiveOrStaged: (environment, value) =>
        Effect.map(Ref.get(index), (current) =>
          isActiveOrStaged(environment, current) ? Option.some(value) : Option.none(),
        ),
    });
  }),
);
