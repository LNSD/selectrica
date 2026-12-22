import { Effect, Layer, Option, Redacted, Schema } from 'effect';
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

const decodeIds = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)));

const readIds = Effect.map(
  attempt(() => SecureStore.getItemAsync(idsKey, options)),
  (raw) => (raw === null ? [] : Option.getOrElse(decodeIds(raw), () => [])),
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
        const ids = yield* readIds;
        if (!ids.includes(id)) yield* writeIds([...ids, id]);
        yield* attempt(() => SecureStore.setItemAsync(keyOf(id), Redacted.value(secret), options));
      }),
    remove: (id) =>
      Effect.gen(function* () {
        yield* attempt(() => SecureStore.deleteItemAsync(keyOf(id), options));
        const ids = yield* readIds;
        if (ids.includes(id)) yield* writeIds(ids.filter((each) => each !== id));
      }),
    ids: readIds,
  }),
);
