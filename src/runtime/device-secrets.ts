import { Data, Effect, Layer, Option, Redacted, Schema } from 'effect';
import * as SecureStore from 'expo-secure-store';
import { SecretFailure, SecretStore } from '../services/environment/secrets';

// The protected store has no way to list its entries, so the IDs it holds are kept in it too, as one entry.
const idsKey = 'secret-ids';
// Keys allow only letters, digits, '.', '-' and '_'; an ID is hex and '/', so '/' is replaced.
const keyOf = (id: string) => `secret.${id.replaceAll('/', '.')}`;

const options: SecureStore.SecureStoreOptions = {
  // Readable while the phone is unlocked, never moved to another phone by a backup (adr-014 decision 1).
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new SecretFailure({ cause }) });

const decodeIds = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)), {
  errors: 'all',
});

/** The list of IDs is there and cannot be read. It carries nothing of what was found. */
class UnreadableIds extends Data.TaggedError('UnreadableIds') {}

/** The IDs held: empty before the first secret, none when the list is there and cannot be read. */
const readIds = Effect.gen(function* () {
  const raw = yield* attempt(() => SecureStore.getItemAsync(idsKey, options));
  if (raw === null) return Option.some<ReadonlyArray<string>>([]);
  const ids = decodeIds(raw);
  if (Option.isNone(ids)) yield* Effect.logWarning('unreadable list of secret IDs');
  return ids;
});

// An unreadable list fails, and only `relist` writes over it: a new one has to name the secret in use, which this store
// does not know.
const knownIds = Effect.flatMap(
  readIds,
  Option.match({
    onNone: () => Effect.fail(new SecretFailure({ cause: new UnreadableIds() })),
    onSome: Effect.succeed,
  }),
);

const writeIds = (ids: ReadonlyArray<string>) =>
  attempt(() => SecureStore.setItemAsync(idsKey, JSON.stringify(ids), options));

/** The phone's protected store, over `expo-secure-store`: the Android Keystore and the iOS Keychain. */
export const layer = Layer.succeed(
  SecretStore,
  SecretStore.of({
    get: (id) =>
      Effect.map(
        attempt(() => SecureStore.getItemAsync(keyOf(id), options)),
        (value) => Option.map(Option.fromNullOr(value), Redacted.make),
      ),
    // The ID is listed before the secret is written, so a secret is never held unlisted, where no cleanup finds it.
    set: (id, secret) =>
      Effect.gen(function* () {
        const ids = yield* knownIds;
        if (!ids.includes(id)) yield* writeIds([...ids, id]);
        yield* attempt(() => SecureStore.setItemAsync(keyOf(id), Redacted.value(secret), options));
      }),
    // The secret goes even when the list cannot be read, so signing out still works: an ID listed with no secret is
    // harmless.
    remove: (id) =>
      Effect.gen(function* () {
        yield* attempt(() => SecureStore.deleteItemAsync(keyOf(id), options));
        const ids = yield* readIds;
        if (Option.isSome(ids) && ids.value.includes(id))
          yield* writeIds(ids.value.filter((each) => each !== id));
      }),
    ids: knownIds,
    // One write, so the phone holds the old list or the new one. An interrupted write could still land after the next
    // one and undo it, so it is not interruptible.
    relist: (inUse) =>
      Effect.gen(function* () {
        if (Option.isSome(yield* readIds)) return;
        yield* writeIds(yield* inUse);
        yield* Effect.logWarning('list of secret IDs replaced');
      }).pipe(Effect.uninterruptible),
  }),
);
