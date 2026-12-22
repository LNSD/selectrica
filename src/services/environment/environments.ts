import {
  Context,
  Data,
  Effect,
  Layer,
  Option,
  Random,
  type Redacted,
  Ref,
  Schema,
  Semaphore,
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { cloudUrl, Server } from '../../client/server';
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
import { type SecretFailure, SecretStore, tracedSecrets } from './secrets';

/**
 * What stored data belongs to (adr-014 decisions 10 and 14): a server, then an account on it, then a workspace of
 * that account. Two servers or accounts whose workspaces share IDs never share a copy.
 */
export interface Stamp {
  readonly environment: EnvironmentKey;
  readonly account?: { readonly id: string; readonly workspace?: string };
}

/**
 * How a sign-in was made: a session returned for an emailed code, which is renewed, or a pasted personal access token,
 * which is not and is withdrawn at sign-out (adr-014 decisions 2 to 5 and 11).
 */
export const SignInKind = Schema.Literals(['session', 'token']);
export type SignInKind = typeof SignInKind.Type;

/** What is known of a sign-in besides its secret: how it was made and the server-issued account it signs in. */
export interface SignInDetails {
  readonly kind: SignInKind;
  readonly account: string;
}

/** A sign-in on a server and its credential, read from the protected store. */
export interface SignIn extends SignInDetails {
  readonly id: string;
  readonly secret: Redacted.Redacted<string>;
}

/** `commit` was called with no replacement staged. */
export class NothingStaged extends Data.TaggedError('NothingStaged') {}

/**
 * The active server, its staged replacement and their sign-ins (adr-014 decisions 1, 6, 8 and 9). It is the only
 * place the app's server is chosen: it points the client's `Server` at the active one, and `Server` keeps only the
 * address and the scope of the requests made against it.
 */
export class Environments extends Context.Service<
  Environments,
  {
    readonly active: Effect.Effect<Option.Option<Environment>>;
    readonly pending: Effect.Effect<Option.Option<Environment>>;
    /** Stages a replacement under a new key; an earlier staged one is discarded. The active server is untouched. */
    readonly stage: (url: string) => Effect.Effect<Environment, StorageFailure>;
    /** Cancel or failure: removes only the staged replacement and its data. */
    readonly discard: Effect.Effect<void, StorageFailure>;
    /** Makes the staged replacement active in one write, stops the old server's requests and removes its data. */
    readonly commit: Effect.Effect<Environment, StorageFailure | NothingStaged>;
    /** Removes the active server and everything stored under it, and stops its requests. */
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
    readonly clearAccount: (
      environment: EnvironmentKey,
      account: string,
    ) => Effect.Effect<void, StorageFailure>;
    /** Removes everything stored for one workspace of an account, once it is no longer listed (adr-014 decision 10). */
    readonly clearWorkspace: (
      environment: EnvironmentKey,
      account: string,
      workspace: string,
    ) => Effect.Effect<void, StorageFailure>;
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

// `kind` and `account` arrived after the first format, which only setup could write and never did; a reference
// without them is read as a sign-in that cannot be used, so it opens signed-out recovery.
const SignInReference = Schema.Struct({
  id: Schema.String,
  kind: Schema.optionalKey(SignInKind),
  account: Schema.optionalKey(Schema.String),
});
const signInKey = (environment: EnvironmentKey) => `${environmentPrefix(environment)}sign-in`;
/** Binds a secret to its server and sign-in (decision 1). */
const secretId = (environment: EnvironmentKey, signIn: string) => `${environment}/${signIn}`;

// 128 random bits as hex: an opaque name that says nothing about what it names.
const randomName = Effect.map(
  Effect.all(Array.from({ length: 4 }, () => Random.nextIntBetween(0, 0xffffffff))),
  (parts) => parts.map((part) => part.toString(16).padStart(8, '0')).join(''),
);

const stampPrefix = ({ environment, account }: Stamp) =>
  environmentPrefix(environment) +
  (account === undefined ? '' : `account/${account.id}/`) +
  (account?.workspace === undefined ? '' : `workspace/${account.workspace}/`);

const storageFailure = (cause: unknown) => new StorageFailure({ cause });

const retiringWith = (current: Index, environment: Option.Option<Environment>) =>
  Option.match(environment, {
    onNone: () => current.retiring,
    onSome: ({ key }) => [...current.retiring, key],
  });

/**
 * Reads the stored index, finishes any cleanup a restart interrupted, discards orphaned secrets (decisions 1 and 9)
 * and points `Server` at the active server. A staged replacement survives the restart so its sign-in can resume
 * (decision 8).
 */
export const layer = Layer.effect(
  Environments,
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const secrets = tracedSecrets(yield* SecretStore);
    const server = yield* Server;
    const lock = Semaphore.makeUnsafe(1);
    const indexRecord = records(store, Index);
    const signIns = records(store, SignInReference);
    const index = yield* Ref.make(
      Option.getOrElse(yield* indexRecord.get(indexKey), () => emptyIndex),
    );

    const save = (next: Index) =>
      Effect.andThen(indexRecord.set(indexKey, next), Ref.set(index, next));

    const clear = (stamp: Stamp) => {
      const prefix = stampPrefix(stamp);
      return store
        .clearPrefix(prefix)
        .pipe(Effect.mapError(storageFailure), storageSpan('storage.clear', prefix));
    };

    // Removes every secret no active or staged sign-in refers to. A protected store that fails is left alone; the
    // next start tries again.
    const discardOrphans = Effect.gen(function* () {
      const current = yield* Ref.get(index);
      const kept = new Set<string>();
      for (const environment of [current.active, current.pending]) {
        if (Option.isNone(environment)) continue;
        const { key } = environment.value;
        const reference = yield* signIns.get(signInKey(key));
        if (Option.isSome(reference)) kept.add(secretId(key, reference.value.id));
      }
      for (const id of yield* secrets.ids) {
        if (!kept.has(id)) yield* secrets.remove(id);
      }
    }).pipe(Effect.catchTag('SecretFailure', () => Effect.void));

    // Removes retired keys' data, then drops them from the index. The index is written last, so an interruption
    // leaves them listed and the next start finishes the job. Their secrets are orphans by then.
    const cleanUp = Effect.gen(function* () {
      const current = yield* Ref.get(index);
      if (current.retiring.length > 0) {
        for (const key of current.retiring) yield* clearEnvironment(store, key);
        yield* save({ ...current, retiring: [] });
      }
      yield* discardOrphans;
    });

    yield* cleanUp;
    const startedOn = (yield* Ref.get(index)).active;
    if (Option.isSome(startedOn)) yield* server.change(startedOn.value.url);

    const isActiveOrStaged = (key: EnvironmentKey, current: Index) =>
      Option.exists(current.active, (environment) => environment.key === key) ||
      Option.exists(current.pending, (environment) => environment.key === key);

    return Environments.of({
      active: Effect.map(Ref.get(index), (current) => current.active),
      pending: Effect.map(Ref.get(index), (current) => current.pending),
      stage: (url) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* Ref.get(index);
            const environment: Environment = { key: EnvironmentKey.make(yield* randomName), url };
            yield* save({
              ...current,
              pending: Option.some(environment),
              retiring: retiringWith(current, current.pending),
            });
            yield* cleanUp;
            return environment;
          }),
        ),
      discard: lock.withPermits(1)(
        Effect.gen(function* () {
          const current = yield* Ref.get(index);
          if (Option.isNone(current.pending)) return;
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
          yield* save({
            active: Option.some(next),
            pending: Option.none(),
            retiring: retiringWith(current, current.active),
          });
          // Closes the old server's scope, which interrupts its requests (adr-004 decision 6).
          yield* server.change(next.url);
          yield* cleanUp;
          return next;
        }),
      ),
      forget: lock.withPermits(1)(
        Effect.gen(function* () {
          const current = yield* Ref.get(index);
          if (Option.isNone(current.active)) return;
          yield* save({
            ...current,
            active: Option.none(),
            retiring: retiringWith(current, current.active),
          });
          // Closes the forgotten server's scope and points the client where a fresh start would.
          yield* server.change(cloudUrl);
          yield* cleanUp;
        }),
      ),
      signIn: (environment, secret, details) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (!isActiveOrStaged(environment, yield* Ref.get(index))) return Option.none();
            const id = yield* randomName;
            yield* secrets.set(secretId(environment, id), secret);
            yield* signIns.set(signInKey(environment), { id, ...details });
            yield* discardOrphans;
            return Option.some(id);
          }),
        ),
      renew: (environment, signIn, secret) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (!isActiveOrStaged(environment, yield* Ref.get(index))) return false;
            const reference = yield* signIns.get(signInKey(environment));
            if (!Option.exists(reference, ({ id }) => id === signIn)) return false;
            yield* secrets.set(secretId(environment, signIn), secret);
            return true;
          }),
        ),
      endSignIn: (environment, signIn) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const reference = yield* signIns.get(signInKey(environment));
            if (!Option.exists(reference, ({ id }) => id === signIn)) return false;
            yield* signIns.remove(signInKey(environment));
            yield* secrets.remove(secretId(environment, signIn));
            return true;
          }),
        ),
      clearAccount: (environment, account) => clear({ environment, account: { id: account } }),
      clearWorkspace: (environment, account, workspace) =>
        clear({ environment, account: { id: account, workspace } }),
      signedIn: (environment) =>
        Effect.gen(function* () {
          const reference = yield* signIns.get(signInKey(environment));
          if (Option.isNone(reference)) return Option.none();
          const { id, kind, account } = reference.value;
          if (kind === undefined || account === undefined) return Option.none();
          const secret = yield* secrets.get(secretId(environment, id));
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
