import { Data, Effect, Option, Schema } from 'effect';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import { recordRejection } from '../../client/evidence';

/**
 * The phone's own name for a server, generated on the phone and never derived from its address (adr-014 decision
 * 8): two servers at different times on the same address, or two servers whose workspaces share IDs, never share
 * stored data.
 */
export const EnvironmentKey = Schema.String.pipe(Schema.brand('EnvironmentKey'));
export type EnvironmentKey = typeof EnvironmentKey.Type;

/** A server the app talks to: its key and the address the user named. */
export const Environment = Schema.Struct({ key: EnvironmentKey, url: Schema.String });
export type Environment = typeof Environment.Type;

/** Phone storage failed to read or write; the user's data is where it was. */
export class StorageFailure extends Data.TaggedError('StorageFailure')<{
  readonly cause: unknown;
}> {}

const storageFailure = (cause: unknown) => new StorageFailure({ cause });

/** What is stored under a key: `Unreadable` when there is text that no known format of the record decodes. */
export type Read<A> =
  | { readonly _tag: 'Found'; readonly value: A }
  | { readonly _tag: 'Absent' }
  | { readonly _tag: 'Unreadable'; readonly raw: string };

/** Typed records in one store, each stored with its format version (adr-014 decision 17). */
export interface Records<A> {
  /** What is stored, left as it is even when unreadable. For a record whose loss the owner must decide on. */
  readonly read: (key: string) => Effect.Effect<Read<A>, StorageFailure>;
  /**
   * The record, or none when absent or unreadable. An unreadable one is moved aside, so this is for a copy that can
   * be loaded or entered again.
   */
  readonly get: (key: string) => Effect.Effect<Option.Option<A>, StorageFailure>;
  readonly set: (key: string, value: A) => Effect.Effect<void, StorageFailure>;
  readonly remove: (key: string) => Effect.Effect<void, StorageFailure>;
  /** Removes what `get` set aside under the key, for a record whose text must not outlive the copy that replaces it. */
  readonly removeSetAside: (key: string) => Effect.Effect<void, StorageFailure>;
}

/**
 * A span for one read or write of app storage, naming the key and never the value. The key is recorded as given, so
 * it must hold no ID a server issued.
 */
export const storageSpan = (name: string, key: string) =>
  Effect.withSpan(name, { attributes: { 'storage.key': key } });

/** Where an unreadable record is moved, in the same store, so it is kept for diagnosis and never read again. */
const unreadable = (key: string) => `unreadable/${key}`;

/**
 * Records of one schema in `store`. Version 1 is the first stored format, so there is nothing earlier to migrate;
 * a later format adds its reader here. An unreadable record never hides the others (decision 17): `get` sets it aside
 * and reads it as absent, and `read` says that it is there and leaves it.
 */
export const records = <A, I>(
  store: KeyValueStore.KeyValueStore,
  schema: Schema.Codec<A, I>,
): Records<A> => {
  const format = Schema.fromJsonString(
    Schema.Struct({ version: Schema.Literal(1), value: schema }),
  );
  const decode = Schema.decodeUnknownEffect(format, { errors: 'all' });
  const encode = Schema.encodeEffect(format);
  const readStored = (key: string) =>
    Effect.gen(function* () {
      const raw = yield* store.get(key);
      if (raw === undefined) return { _tag: 'Absent' } satisfies Read<A>;
      const decoded = yield* Effect.option(Effect.tapError(decode(raw), recordRejection));
      yield* Effect.annotateCurrentSpan('storage.found', Option.isSome(decoded));
      return Option.match(decoded, {
        onNone: (): Read<A> => ({ _tag: 'Unreadable', raw }),
        onSome: ({ value }): Read<A> => ({ _tag: 'Found', value }),
      });
    });
  return {
    read: (key) =>
      readStored(key).pipe(
        Effect.tap(({ _tag }) =>
          _tag === 'Unreadable' ? Effect.logWarning('unreadable record kept') : Effect.void,
        ),
        Effect.mapError(storageFailure),
        storageSpan('storage.get', key),
      ),
    get: (key) =>
      Effect.gen(function* () {
        const stored = yield* readStored(key);
        if (stored._tag === 'Found') return Option.some(stored.value);
        if (stored._tag === 'Unreadable') {
          yield* Effect.logWarning('unreadable record set aside');
          yield* store.set(unreadable(key), stored.raw);
          yield* store.remove(key);
        }
        return Option.none();
      }).pipe(Effect.mapError(storageFailure), storageSpan('storage.get', key)),
    set: (key, value) =>
      Effect.flatMap(encode({ version: 1, value }), (raw) => store.set(key, raw)).pipe(
        Effect.mapError(storageFailure),
        storageSpan('storage.set', key),
      ),
    remove: (key) =>
      store.remove(key).pipe(Effect.mapError(storageFailure), storageSpan('storage.remove', key)),
    removeSetAside: (key) =>
      store
        .remove(unreadable(key))
        .pipe(Effect.mapError(storageFailure), storageSpan('storage.remove', unreadable(key))),
  };
};

/** Every key a server's data is stored under starts with this; removing the prefix removes all of it. */
export const environmentPrefix = (key: EnvironmentKey) => `environment/${key}/`;

/**
 * App storage as one server's records see it. A record opened here stays under the server's prefix wherever it is moved,
 * set aside as unreadable included, so removing the server removes it too.
 */
export const serverStore = (store: KeyValueStore.KeyValueStore, key: EnvironmentKey) =>
  KeyValueStore.prefix(store, environmentPrefix(key));

/** Removes everything stored for a server in app storage (adr-014 decision 9). */
export const clearEnvironment = (store: KeyValueStore.KeyValueStore, key: EnvironmentKey) =>
  store
    .clearPrefix(environmentPrefix(key))
    .pipe(Effect.mapError(storageFailure), storageSpan('storage.clear', environmentPrefix(key)));
