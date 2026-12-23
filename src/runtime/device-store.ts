import AsyncStorage from '@react-native-async-storage/async-storage';
import { Effect, Layer } from 'effect';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';

const attempt = <A>(method: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      new KeyValueStore.KeyValueStoreError({ method, message: 'app storage failed', cause }),
  });

/**
 * App storage on the phone, the store for everything but credentials (adr-014 decision 1), over AsyncStorage. The
 * app's manifest excludes it from backup.
 */
export const layer = Layer.succeed(
  KeyValueStore.KeyValueStore,
  KeyValueStore.makeStringOnly({
    get: (key) =>
      Effect.map(
        attempt('get', () => AsyncStorage.getItem(key)),
        (value) => value ?? undefined,
      ),
    set: (key, value) => attempt('set', () => AsyncStorage.setItem(key, value)),
    remove: (key) => attempt('remove', () => AsyncStorage.removeItem(key)),
    clear: attempt('clear', () => AsyncStorage.clear()),
    size: Effect.map(
      attempt('size', () => AsyncStorage.getAllKeys()),
      (keys) => keys.length,
    ),
    keys: Effect.map(
      attempt('keys', () => AsyncStorage.getAllKeys()),
      (keys) => [...keys],
    ),
  }),
);
