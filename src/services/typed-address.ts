import { Effect, Option, Schema } from 'effect';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import { records } from './environment/record';

// App settings, kept apart from any server's data (adr-014 decision 6).
const typedAddressKey = 'setup/address';

const addresses = Effect.gen(function* () {
  return records(yield* KeyValueStore.KeyValueStore, Schema.String);
});

/** The address the person typed for a server not yet remembered, kept across restarts (adr-014 decision 16). */
export const typedAddress = Effect.flatMap(addresses, (stored) => stored.get(typedAddressKey)).pipe(
  Effect.orElseSucceed(() => Option.none<string>()),
);

/** Forgets the typed address, once its server is remembered. */
export const clearTypedAddress = Effect.flatMap(addresses, (stored) =>
  stored.remove(typedAddressKey),
);

/** Keeps the typed address, or clears it when the field is empty. A failed write leaves the field as it is. */
export const saveTypedAddress = (text: string) =>
  (text.trim() === ''
    ? clearTypedAddress
    : Effect.flatMap(addresses, (stored) => stored.set(typedAddressKey, text))
  ).pipe(Effect.ignore);
