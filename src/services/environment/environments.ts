import {
  Cause,
  Context,
  Data,
  Effect,
  Exit,
  Layer,
  Option,
  type Redacted,
  Ref,
  Schema,
  Scope,
  Semaphore,
} from 'effect';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import { AccountId } from '../../client/account';
import { AgentId } from '../../client/agents';
import { cloudUrl, openSession, Server, type ServerSession } from '../../client/server';
import type { SkillId } from '../../client/skills';
import { SquadId } from '../../client/squads';
import { randomHex } from '../../client/transport';
import { WorkspaceId } from '../../client/workspaces';
import {
  credentialsIn,
  type KeptSecrets,
  type SecretName,
  type SignInDetails,
  SignInId,
} from './credentials';
import {
  folderName,
  type HeldImage,
  ImageFiles,
  idOfFolder,
  personFolder,
  picturesFolder,
  squadPicturesFolder,
} from './image-files';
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

export type { SignInDetails, SignInId, SignInKind } from './credentials';

/**
 * What stored data belongs to (adr-014 decisions 10 and 14): a server, then an account on it, then a workspace of
 * that account, then a skill of that workspace. Two servers or accounts whose workspaces share IDs never share a copy.
 */
export interface Stamp {
  readonly environment: EnvironmentKey;
  readonly account?: {
    readonly id: AccountId;
    readonly workspace?: WorkspaceId;
    /** A skill of `workspace`, whose record goes with everything of the workspace. */
    readonly skill?: SkillId;
    /**
     * The `generation` the work began under. Its writes are dropped once this data has been cleared since.
     */
    readonly generation: number;
  };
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

/**
 * The images the phone holds for the items of one owner: an account's workspaces, its own person, or a workspace's
 * agents or squads. A change is dropped once the owner's data has been cleared or its server retired, as a record's
 * write is (adr-019 decision 8).
 */
export interface Images<Id> {
  /** The items the phone has a folder for, whether or not it holds an image that can be read. */
  readonly ids: Effect.Effect<ReadonlyArray<Id>, StorageFailure>;
  /** Every image the phone holds for the owner. */
  readonly held: Effect.Effect<ReadonlyMap<Id, HeldImage>, StorageFailure>;
  /** Keeps an item's image in place of its earlier one; none when the change was dropped. */
  readonly set: (
    id: Id,
    address: string,
    image: Uint8Array,
  ) => Effect.Effect<Option.Option<HeldImage>, StorageFailure>;
  /** Removes an item's image. A workspace's agents and squads keep theirs. */
  readonly removeImage: (id: Id) => Effect.Effect<void, StorageFailure>;
  /** Removes every image kept for an item that is gone, those of its agents and squads included. */
  readonly remove: (id: Id) => Effect.Effect<void, StorageFailure>;
}

/** A sign-in on a server and its credential, read from the protected store. */
export interface SignIn extends SignInDetails {
  readonly id: SignInId;
  readonly secret: Redacted.Redacted<string>;
}

/** The active server with the client's session on it, read together. */
export interface ActiveSession {
  readonly environment: EnvironmentKey;
  readonly server: ServerSession;
}

/**
 * A staged replacement with the client's session on it. Signing in to it runs on this session, so nothing meant for it
 * reaches the active server, and nothing of the active server reaches it (adr-014 decision 7).
 */
export interface StagedServer {
  readonly environment: Environment;
  readonly server: ServerSession;
}

/**
 * The stored list of servers is text this build cannot decode, as after going back to an older build. It and all it
 * names, secrets included, are where they were, unless `startOver` has begun.
 */
export class UnreadableServerList extends Data.TaggedError('UnreadableServerList')<{
  /** The person started over and that did not finish, so part of what the list named may be gone. */
  readonly startingOver: boolean;
}> {}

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
    /** The staged replacement and the client's session on it, read together. */
    readonly staged: Effect.Effect<Option.Option<StagedServer>>;
    /**
     * Stages a replacement; the active server is untouched. The server already staged keeps its key and what was
     * entered for it, so an interrupted sign-in goes on; any other earlier one is discarded.
     */
    readonly stage: (url: string) => Effect.Effect<Environment, StorageFailure>;
    /**
     * Cancel or failure: removes only the staged replacement `environment` and its data, and stops its requests. It
     * leaves one staged since, and one that became active. It fails while data is left to remove; asked again, it goes
     * on.
     */
    readonly discard: (environment: EnvironmentKey) => Effect.Effect<void, StorageFailure>;
    /**
     * Makes the staged replacement active in one write and stops the old server's requests. It fails only when nothing
     * changed: removing the old server's data follows, and what that leaves is removed by the next change or start.
     */
    readonly commit: Effect.Effect<Environment, StorageFailure | NothingStaged>;
    /**
     * Commits the staged replacement together with its sign-in, accepted on the session `issuer`. The write that
     * switches servers is the one that makes the sign-in count: before it the old server and its sign-in are
     * untouched, and a secret left by a failure or a restart is an orphan. Returns whether it switched: not when
     * `issuer` is no longer the staged session, and nothing is then saved.
     */
    readonly commitSignedIn: (
      issuer: ServerSession,
      secret: Redacted.Redacted<string>,
      details: SignInDetails,
    ) => Effect.Effect<boolean, StorageFailure | SecretFailure>;
    /**
     * Removes the active server `environment`, any replacement staged beside it and everything stored under them, and
     * stops their requests: the phone then has no server. It leaves a server that became active since. A failure means
     * that nothing changed: removing the data follows, and what that leaves is removed by the next change or start.
     */
    readonly forget: (environment: EnvironmentKey) => Effect.Effect<void, StorageFailure>;
    /**
     * Saves a new sign-in on the active server: the secret first, then its reference; the previous secret is then removed
     * (decision 1). Returns the sign-in's ID, or none when the server is not active, as for a late reply after a change
     * of server; nothing is then saved. A staged server's sign-in is saved only by `commitSignedIn`.
     */
    readonly signIn: (
      environment: EnvironmentKey,
      secret: Redacted.Redacted<string>,
      details: SignInDetails,
    ) => Effect.Effect<Option.Option<SignInId>, StorageFailure | SecretFailure>;
    /**
     * Replaces the secret of a renewed session, only while `signIn` is still the server's sign-in; the sign-in keeps
     * its ID (adr-014 decisions 3 and 14). Returns whether it was saved.
     */
    readonly renew: (
      environment: EnvironmentKey,
      signIn: SignInId,
      secret: Redacted.Redacted<string>,
    ) => Effect.Effect<boolean, StorageFailure | SecretFailure>;
    /**
     * Ends `signIn`, if it is still the server's sign-in: its reference first, so it is never read again, then its
     * secret (adr-014 decisions 11 and 12). Data stored under its account stays. Returns whether it was ended.
     */
    readonly endSignIn: (
      environment: EnvironmentKey,
      signIn: SignInId,
    ) => Effect.Effect<boolean, StorageFailure | SecretFailure>;
    /**
     * Removes the active server's sign-in for a sign-out, one that cannot be read included, then every secret no sign-in
     * refers to, as an `endSignIn` that failed after its first step leaves. It fails when either store does, so a
     * sign-out never counts as finished while a secret the phone can still name may be there.
     */
    readonly removeSignIn: (
      environment: EnvironmentKey,
    ) => Effect.Effect<void, StorageFailure | SecretFailure>;
    /**
     * Which life of an account's data, or of one workspace's, is current: clearing it starts another. None from the
     * moment the account is cleared until it signs in again. Work that may end late captures it before it starts and
     * stamps its records with it (adr-014 decision 14).
     */
    readonly generation: (
      owner: AccountOwner & { readonly workspace?: WorkspaceId },
    ) => Effect.Effect<Option.Option<number>>;
    /**
     * Removes everything stored for an account on a server (adr-014 decisions 11 and 13). Nothing is written for it
     * again until its next `signIn`, whatever work is still running.
     */
    readonly clearAccount: (owner: AccountOwner) => Effect.Effect<void, StorageFailure>;
    /** Removes everything stored for one workspace of an account, once it is no longer listed (adr-014 decision 10). */
    readonly clearWorkspace: (owner: WorkspaceOwner) => Effect.Effect<void, StorageFailure>;
    /**
     * The server's sign-in: none when signed out, when its secret is missing or when its reference cannot be decoded,
     * which opens signed-out recovery. An undecodable reference and its secret stay until the next sign-in or sign-out. A
     * failed read of the protected store fails and leaves the sign-in saved; the caller shows dated data, withholds
     * authenticated calls and retries on start or return (decision 1).
     */
    readonly signedIn: (
      environment: EnvironmentKey,
    ) => Effect.Effect<Option.Option<SignIn>, StorageFailure | SecretFailure>;
    /**
     * Whether the server's saved sign-in cannot be used and may have been a pasted token, which then cannot be
     * withdrawn: its reference cannot be decoded or lacks its details, or the secret of a token is missing. False when
     * no sign-in is saved, as after a sign-out that removed it and was closed before its end.
     */
    readonly mayHaveLostToken: (
      environment: EnvironmentKey,
    ) => Effect.Effect<boolean, StorageFailure | SecretFailure>;
    /**
     * Versioned records of one schema, filed under the stamp (decision 17). A write for a server that is neither
     * active nor staged is dropped, so a retired server's data never comes back (decisions 9 and 14); so is one for
     * an account or workspace cleared since the stamp's generation.
     */
    readonly records: <A, I>(stamp: Stamp, schema: Schema.Codec<A, I>) => Records<A>;
    /** The workspace logos of an account, in the life of its data that `generation` names. */
    readonly logos: (of: AccountOwner & { readonly generation: number }) => Images<WorkspaceId>;
    /** The pictures of a workspace's agents, in the life of its data that `generation` names. */
    readonly pictures: (of: WorkspaceOwner & { readonly generation: number }) => Images<AgentId>;
    /** The pictures of a workspace's squads, in the same way. */
    readonly squadPictures: (
      of: WorkspaceOwner & { readonly generation: number },
    ) => Images<SquadId>;
    /** The picture of the account's own person, in the life of its data that `generation` names. */
    readonly personPicture: (
      of: AccountOwner & { readonly generation: number },
    ) => Images<AccountId>;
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

/** What the list reads while `startOver` runs. Its version is no number, so no build ever takes it for a list. */
const startingOver = '{"version":"starting-over"}';

/** Where a stamp's data is kept, whatever its generation. */
interface Location {
  readonly environment: EnvironmentKey;
  readonly account?: Omit<NonNullable<Stamp['account']>, 'generation'>;
}

// Both forms of a stamp's prefix come from here, so an ID added to one is masked in the other.
const prefixWith = (issuedId: (id: string) => string, { environment, account }: Location) =>
  environmentPrefix(environment) +
  (account === undefined ? '' : `account/${issuedId(account.id)}/`) +
  (account?.workspace === undefined ? '' : `workspace/${issuedId(account.workspace)}/`) +
  (account?.skill === undefined ? '' : `skill/${issuedId(account.skill)}/`);

const stampPrefix = (stamp: Location) => prefixWith((id) => id, stamp);

/** Where a location's logos and pictures are: the same levels as its prefix, as folders. */
const imageFolder = ({ environment, account }: Location) =>
  [environment, account?.id, account?.workspace]
    .filter((id) => id !== undefined)
    .map(folderName)
    .join('/');

/** The prefix as a trace may hold it: `*` stands for each ID the server issued. */
const stampLabel = (stamp: Location) => prefixWith(() => '*', stamp);

/** How often the data under a prefix was cleared in this run, and whether it may be written. */
interface Life {
  readonly generation: number;
  readonly open: boolean;
}

const lifeOf = (lives: ReadonlyMap<string, Life>, location: Location): Life =>
  lives.get(stampPrefix(location)) ?? { generation: 0, open: true };

/** The generation of a stamp's data: it changes when either its account or its workspace is cleared. */
const generationIn = (
  lives: ReadonlyMap<string, Life>,
  environment: EnvironmentKey,
  { id, workspace }: NonNullable<Location['account']>,
) => {
  const account = lifeOf(lives, { environment, account: { id } });
  if (!account.open) return Option.none<number>();
  return Option.some(
    account.generation +
      (workspace === undefined
        ? 0
        : lifeOf(lives, { environment, account: { id, workspace } }).generation),
  );
};

const storageFailure = (cause: unknown) => new StorageFailure({ cause });

const retiringWith = (current: Index, environment: Option.Option<Environment>) =>
  Option.match(environment, {
    onNone: () => current.retiring,
    onSome: ({ key }) => [...current.retiring, key],
  });

/**
 * Reads the stored index, finishes any cleanup a restart interrupted, discards orphaned secrets (decisions 1 and 9)
 * and points `Server` at the active server. A staged replacement survives the restart, with what was entered for it, so
 * its sign-in can resume (decision 8); a sign-in that was not committed with it does not. Only an index that cannot be
 * read or decoded fails the start, before any cleanup: nothing is then known of the servers, and starting with none
 * would replace them and discard their secrets. Cleanup that fails waits for the next change or start.
 */
export const layer = Layer.effect(
  Environments,
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const credentials = credentialsIn(store, yield* SecretStore);
    const imageFiles = yield* ImageFiles;
    const server = yield* Server;
    const lock = Semaphore.makeUnsafe(1);
    const indexRecord = records(store, Index);
    const stored = yield* indexRecord.read(indexKey);
    // The text stays in place, so a build that knows its format still finds the servers (decision 17).
    if (stored._tag === 'Unreadable')
      return yield* new UnreadableServerList({ startingOver: stored.raw === startingOver });
    const index = yield* Ref.make(stored._tag === 'Found' ? stored.value : emptyIndex);

    // The stored index and the one in memory change together: an interruption waits until both have.
    const save = (next: Index) =>
      Effect.uninterruptible(Effect.andThen(indexRecord.set(indexKey, next), Ref.set(index, next)));

    // Moves the client with the index, so an interruption never leaves it on a server that is no longer active.
    // The move closes the previous server's scope, which interrupts its requests (adr-004 decision 6).
    const saveAndMove = (next: Index, move: Effect.Effect<void>) =>
      Effect.uninterruptible(Effect.andThen(save(next), move));

    // The session on the staged server: there is one exactly while the index has a pending server. Both change under
    // the lock.
    const stagedSession = yield* Ref.make(
      yield* Option.match((yield* Ref.get(index)).pending, {
        onNone: () => Effect.succeed(Option.none<ServerSession>()),
        onSome: ({ url }) => Effect.asSome(openSession(url)),
      }),
    );
    const closeStaged = Effect.flatMap(
      Ref.getAndSet(stagedSession, Option.none()),
      Option.match({
        onNone: () => Effect.void,
        onSome: ({ scope }) => Scope.close(scope, Exit.void),
      }),
    );
    yield* Effect.addFinalizer(() => closeStaged);
    const readStaged = Effect.gen(function* () {
      const { pending } = yield* Ref.get(index);
      return Option.all({ environment: pending, server: yield* Ref.get(stagedSession) });
    });

    // The data cleared in this run. It changes, and decides on a write, only under the lock. `generation` reads it
    // without: what it returns is checked again at the write.
    const lives = yield* Ref.make<ReadonlyMap<string, Life>>(new Map());
    const setLife = (location: Location, change: (life: Life) => Life) =>
      Ref.update(lives, (all) =>
        new Map(all).set(stampPrefix(location), change(lifeOf(all, location))),
      );

    // Ends the data's life first, so a write that waits for the lock is dropped even if removing fails. An interrupted
    // removal could go on in the platform's store after the lock is released, so it is not interruptible.
    const clear = (location: Location, { open }: Pick<Life, 'open'>) =>
      lock.withPermits(1)(
        Effect.andThen(
          setLife(location, ({ generation }) => ({ generation: generation + 1, open })),
          store
            .clearPrefix(stampPrefix(location))
            .pipe(
              Effect.mapError(storageFailure),
              storageSpan('storage.clear', stampLabel(location)),
              Effect.andThen(imageFiles.remove(imageFolder(location))),
            ),
        ).pipe(Effect.uninterruptible),
      );

    // Cleanup that a change already made, or a start, does not depend on. Its failure is recorded and fails neither;
    // what is left is still listed, or is still an orphan, so the next change or start tries again.
    const orPostpone = (cleanup: Effect.Effect<void, StorageFailure | SecretFailure>) =>
      cleanup.pipe(
        Effect.catch((failure) => Effect.logWarning('cleanup postponed', Cause.fail(failure))),
      );

    // The active sign-in's secret. With a reference that cannot be decoded, any secret of the active server may be that
    // one, so all of them count. A staged server never has a sign-in of its own: its secret is written in the same locked
    // step that makes it active, so one found outside that step was never committed.
    const secretsInUse = Effect.gen(function* () {
      const { active } = yield* Ref.get(index);
      if (Option.isNone(active)) return Option.none<KeptSecrets>();
      const environment = active.value.key;
      const reference = yield* credentials.reference(environment);
      switch (reference._tag) {
        case 'Found':
          return Option.some<KeptSecrets>({ environment, signIn: reference.value.id });
        case 'Unreadable':
          return Option.some<KeptSecrets>({ environment });
        case 'Absent':
          return Option.none<KeptSecrets>();
      }
    });

    // Removes every secret but the active sign-in's.
    const discardOrphans = Effect.flatMap(secretsInUse, credentials.removeSecretsExcept);

    // An unreadable list of secret IDs would refuse every new secret and every cleanup, for good. The new one names the
    // active sign-in; what only the old one named stays on the phone (adr-014 decision 1).
    const relistSecrets = credentials.relistSecrets(secretsInUse);
    const setSecret = (name: SecretName, secret: Redacted.Redacted<string>) =>
      Effect.andThen(relistSecrets, credentials.setSecret(name, secret));

    // Removes retired keys' secrets, which are orphans by now, then their data, then drops them from the index. The
    // index is written last, so an interruption leaves them listed and the next start finishes the job. It fails
    // while a retired key still holds data.
    const cleanUp = Effect.gen(function* () {
      yield* orPostpone(discardOrphans);
      const current = yield* Ref.get(index);
      if (current.retiring.length > 0) {
        for (const key of current.retiring) {
          yield* clearEnvironment(store, key);
          yield* imageFiles.remove(imageFolder({ environment: key }));
        }
        yield* save({ ...current, retiring: [] });
      }
    });

    // Images of a server or an account the phone holds nothing else of, as a removal cut short between the two stores
    // leaves, or an app that knew no images (adr-019 decision 9). The workspace list has no say: it may be incomplete.
    const discardStrayImages = Effect.gen(function* () {
      const environments = yield* imageFiles.folders('');
      if (environments.length === 0) return;
      const { active, pending } = yield* Ref.get(index);
      const known = new Set([active, pending].flatMap(Option.toArray).map(({ key }) => key));
      const keys = yield* Effect.mapError(store.keys, storageFailure);
      for (const folder of environments) {
        const environment = EnvironmentKey.make(idOfFolder(folder));
        if (!known.has(environment)) {
          yield* imageFiles.remove(folder);
          continue;
        }
        for (const name of yield* imageFiles.folders(folder)) {
          const prefix = stampPrefix({
            environment,
            account: { id: AccountId.make(idOfFolder(name)) },
          });
          if (!keys.some((key) => key.startsWith(prefix)))
            yield* imageFiles.remove(`${folder}/${name}`);
        }
      }
    });

    yield* orPostpone(cleanUp);
    yield* orPostpone(discardStrayImages);
    const startedOn = (yield* Ref.get(index)).active;
    if (Option.isSome(startedOn)) yield* server.change(startedOn.value.url);

    // The one write that switches servers: the replacement becomes active and the old key is retired. The client goes on
    // with the session the replacement was signed in to on.
    const switchTo = (current: Index, { environment, server: session }: StagedServer) =>
      Effect.andThen(
        saveAndMove(
          {
            active: Option.some(environment),
            pending: Option.none(),
            retiring: retiringWith(current, current.active),
          },
          Effect.andThen(Ref.set(stagedSession, Option.none()), server.moveTo(session)),
        ),
        orPostpone(cleanUp),
      );

    const isActive = (key: EnvironmentKey, current: Index) =>
      Option.exists(current.active, (environment) => environment.key === key);
    const isActiveOrStaged = (key: EnvironmentKey, current: Index) =>
      isActive(key, current) ||
      Option.exists(current.pending, (environment) => environment.key === key);

    /** Whether a stamp's data may still be written: its server is active or staged, and it was not cleared since. */
    const isCurrent = ({ environment, account }: Stamp) =>
      Effect.gen(function* () {
        if (!isActiveOrStaged(environment, yield* Ref.get(index))) return false;
        if (account === undefined) return true;
        const generation = generationIn(yield* Ref.get(lives), environment, account);
        return Option.contains(generation, account.generation);
      });
    // Under the lock, so neither a change of server nor a clear can land between the check and the write, nor while an
    // interrupted write is still landing.
    const ifCurrent = <A, E>(stamp: Stamp, write: Effect.Effect<A, E>) =>
      lock.withPermits(1)(
        Effect.uninterruptible(
          Effect.flatMap(isCurrent(stamp), (yes) =>
            yes ? Effect.asSome(write) : Effect.succeedNone,
          ),
        ),
      );

    /** The images of the items whose folders are in `folder`, changed only while the stamp is current. */
    const imagesIn = <Id extends string>(
      stamp: Stamp,
      folder: string,
      make: (id: string) => Id,
    ): Images<Id> => {
      const folderOf = (id: Id) => `${folder}/${folderName(id)}`;
      const ids = Effect.map(imageFiles.folders(folder), (names) =>
        // The person's own picture lies beside the workspaces' logos and has no ID to make from its folder's name.
        names.filter((name) => name !== personFolder).map((name) => make(idOfFolder(name))),
      );
      return {
        ids,
        held: Effect.gen(function* () {
          const held = new Map<Id, HeldImage>();
          for (const id of yield* ids) {
            const image = yield* imageFiles.get(folderOf(id));
            if (Option.isSome(image)) held.set(id, image.value);
            // Each read blocks the JavaScript thread, and a workspace can have hundreds of agents.
            yield* Effect.yieldNow;
          }
          return held;
        }),
        set: (id, address, image) => ifCurrent(stamp, imageFiles.set(folderOf(id), address, image)),
        removeImage: (id) => Effect.asVoid(ifCurrent(stamp, imageFiles.removeImage(folderOf(id)))),
        remove: (id) => Effect.asVoid(ifCurrent(stamp, imageFiles.remove(folderOf(id)))),
      };
    };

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
      staged: lock.withPermits(1)(readStaged),
      stage: (url) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* Ref.get(index);
            if (Option.isSome(current.pending) && current.pending.value.url === url)
              return current.pending.value;
            const environment: Environment = { key: EnvironmentKey.make(yield* randomHex), url };
            const session = yield* openSession(url);
            yield* saveAndMove(
              {
                ...current,
                pending: Option.some(environment),
                retiring: retiringWith(current, current.pending),
              },
              Effect.andThen(closeStaged, Ref.set(stagedSession, Option.some(session))),
            );
            yield* orPostpone(cleanUp);
            return environment;
          }),
        ),
      discard: (environment) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* Ref.get(index);
            if (Option.exists(current.pending, ({ key }) => key === environment))
              yield* saveAndMove(
                {
                  ...current,
                  pending: Option.none(),
                  retiring: retiringWith(current, current.pending),
                },
                closeStaged,
              );
            yield* cleanUp;
          }),
        ),
      commit: lock.withPermits(1)(
        Effect.gen(function* () {
          const current = yield* Ref.get(index);
          const staged = yield* readStaged;
          if (Option.isNone(staged)) return yield* new NothingStaged();
          yield* switchTo(current, staged.value);
          return staged.value.environment;
        }),
      ),
      commitSignedIn: (issuer, secret, details) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* Ref.get(index);
            const staged = yield* readStaged;
            if (Option.isNone(staged) || staged.value.server !== issuer) return false;
            const environment = staged.value.environment.key;
            const id = SignInId.make(yield* randomHex);
            yield* setSecret({ environment, signIn: id }, secret);
            yield* credentials.setReference(environment, { id, ...details });
            yield* switchTo(current, staged.value);
            return true;
          }).pipe(Effect.tapError(() => orPostpone(discardOrphans))),
        ),
      forget: (environment) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* Ref.get(index);
            // The client then points where a fresh start would.
            if (isActive(environment, current)) {
              const removed = [current.active, current.pending].flatMap(Option.toArray);
              yield* saveAndMove(
                {
                  active: Option.none(),
                  pending: Option.none(),
                  retiring: [...current.retiring, ...removed.map(({ key }) => key)],
                },
                Effect.andThen(closeStaged, server.change(cloudUrl)),
              );
            }
            yield* orPostpone(cleanUp);
          }),
        ),
      signIn: (environment, secret, details) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (!isActive(environment, yield* Ref.get(index))) return Option.none();
            const id = SignInId.make(yield* randomHex);
            yield* setSecret({ environment, signIn: id }, secret);
            yield* credentials.setReference(environment, { id, ...details });
            yield* setLife({ environment, account: { id: details.account } }, (life) => ({
              ...life,
              open: true,
            }));
            yield* orPostpone(discardOrphans);
            return Option.some(id);
          }),
        ),
      renew: (environment, signIn, secret) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (!isActive(environment, yield* Ref.get(index))) return false;
            const reference = yield* credentials.reference(environment);
            if (reference._tag !== 'Found' || reference.value.id !== signIn) return false;
            yield* setSecret({ environment, signIn }, secret);
            return true;
          }),
        ),
      endSignIn: (environment, signIn) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const reference = yield* credentials.reference(environment);
            if (reference._tag !== 'Found' || reference.value.id !== signIn) return false;
            yield* credentials.removeReference(environment);
            yield* credentials.removeSecret({ environment, signIn });
            return true;
          }),
        ),
      removeSignIn: (environment) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            // While the reference still says which secret to list: closed after it is gone, the next try finds the secret.
            yield* relistSecrets;
            yield* credentials.removeReference(environment);
            yield* discardOrphans;
          }),
        ),
      generation: ({ environment, account, workspace }) =>
        Effect.map(Ref.get(lives), (all) =>
          generationIn(all, environment, {
            id: account,
            ...(workspace === undefined ? {} : { workspace }),
          }),
        ),
      clearAccount: ({ environment, account }) =>
        clear({ environment, account: { id: account } }, { open: false }),
      clearWorkspace: ({ environment, account, workspace }) =>
        clear({ environment, account: { id: account, workspace } }, { open: true }),
      signedIn: (environment) =>
        Effect.gen(function* () {
          const reference = yield* credentials.reference(environment);
          if (reference._tag !== 'Found') return Option.none();
          const { id, kind, account } = reference.value;
          if (kind === undefined || account === undefined) return Option.none();
          const secret = yield* credentials.secret({ environment, signIn: id });
          return Option.map(secret, (value): SignIn => ({ id, kind, account, secret: value }));
        }),
      mayHaveLostToken: (environment) =>
        Effect.gen(function* () {
          const reference = yield* credentials.reference(environment);
          if (reference._tag === 'Absent') return false;
          if (reference._tag === 'Unreadable') return true;
          const { id, kind, account } = reference.value;
          if (kind === 'session') return false;
          if (kind === undefined || account === undefined) return true;
          return Option.isNone(yield* credentials.secret({ environment, signIn: id }));
        }),
      records: (stamp, schema) => {
        const filed = KeyValueStore.prefix(store, stampPrefix(stamp));
        return records(
          {
            ...filed,
            set: (key, value) => Effect.asVoid(ifCurrent(stamp, filed.set(key, value))),
            remove: (key) => Effect.asVoid(ifCurrent(stamp, filed.remove(key))),
          },
          schema,
        );
      },
      logos: ({ environment, account: id, generation }) =>
        imagesIn(
          { environment, account: { id, generation } },
          imageFolder({ environment, account: { id } }),
          WorkspaceId.make,
        ),
      pictures: ({ environment, account: id, workspace, generation }) =>
        imagesIn(
          { environment, account: { id, workspace, generation } },
          `${imageFolder({ environment, account: { id, workspace } })}/${picturesFolder}`,
          AgentId.make,
        ),
      squadPictures: ({ environment, account: id, workspace, generation }) =>
        imagesIn(
          { environment, account: { id, workspace, generation } },
          `${imageFolder({ environment, account: { id, workspace } })}/${squadPicturesFolder}`,
          SquadId.make,
        ),
      personPicture: ({ environment, account: id, generation }) =>
        imagesIn(
          { environment, account: { id, generation } },
          `${imageFolder({ environment, account: { id } })}/${personFolder}`,
          AccountId.make,
        ),
      keepIfActiveOrStaged: (environment, value) =>
        Effect.map(Ref.get(index), (current) =>
          isActiveOrStaged(environment, current) ? Option.some(value) : Option.none(),
        ),
    });
  }),
);

/**
 * Erases the app's setup from the phone, for a person whose list of servers cannot be read and who chose to start over.
 * The app's services have not started then, so it works on the stores alone. It changes nothing unless the list is
 * still there and still unreadable, and the protected store can be read.
 *
 * It first replaces the list with text that no build reads, and removes that last. Whatever stops it in between, an
 * update of the app included, leaves a phone on which no start opens what is left, and the person can start over again.
 * No token is withdrawn, as the server's address is in the text that cannot be read (adr-014 decision 9).
 */
export const startOver = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  const secrets = yield* SecretStore;
  const imageFiles = yield* ImageFiles;
  const stored = yield* records(store, Index).read(indexKey);
  if (stored._tag !== 'Unreadable') return;
  yield* secrets.ids;
  yield* store.set(indexKey, startingOver);
  yield* credentialsIn(store, secrets).removeSecretsExcept(Option.none());
  for (const key of yield* store.keys) {
    if (key !== indexKey) yield* store.remove(key);
  }
  yield* imageFiles.remove('');
  yield* store.remove(indexKey);
}).pipe(
  Effect.catchTag('KeyValueStoreError', (cause) => Effect.fail(storageFailure(cause))),
  // A removal cut short could go on in the platform's store beside the next one.
  Effect.uninterruptible,
  Effect.withSpan('setup.start-over'),
);
