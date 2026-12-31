import { Effect, Layer } from 'effect';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import { Environments } from './environment/environments';
import { records } from './environment/record';

/** Records alone, in memory, for a service whose test is not about servers or accounts. */
export const recordsInMemory = Layer.effect(
  Environments,
  Effect.map(
    KeyValueStore.KeyValueStore,
    (store) =>
      ({
        records: ({ environment, account }, schema) =>
          records(
            KeyValueStore.prefix(store, `${environment}/${account?.id}/${account?.workspace}/`),
            schema,
          ),
      }) as Environments['Service'],
  ),
).pipe(Layer.provide(KeyValueStore.layerMemory));
