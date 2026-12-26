import { Context, Data, Effect, Layer, Option, type Redacted } from 'effect';

/** The phone's protected store failed; what it holds is untouched (adr-014 decision 1). */
export class SecretFailure extends Data.TaggedError('SecretFailure')<{
  readonly cause: unknown;
}> {}

/**
 * The phone's protected store, which holds credentials and nothing else (adr-014 decision 1). The device backend
 * is supplied by the first screen that signs in; tests use `layerMemory`.
 */
export class SecretStore extends Context.Service<
  SecretStore,
  {
    readonly get: (
      id: string,
    ) => Effect.Effect<Option.Option<Redacted.Redacted<string>>, SecretFailure>;
    readonly set: (
      id: string,
      secret: Redacted.Redacted<string>,
    ) => Effect.Effect<void, SecretFailure>;
    readonly remove: (id: string) => Effect.Effect<void, SecretFailure>;
    /** The IDs of the secrets held. It fails when the store's list of them cannot be read. */
    readonly ids: Effect.Effect<ReadonlyArray<string>, SecretFailure>;
    /**
     * Replaces a list of IDs that is there and is unreadable with one naming `inUse`, which is asked for only then. `set`
     * and `ids` work again after it. A list that is readable or missing stays as it is, and one the phone refuses to read
     * fails: it may be healthy (adr-014 decision 1).
     */
    readonly relist: <E>(
      inUse: Effect.Effect<ReadonlyArray<string>, E>,
    ) => Effect.Effect<void, SecretFailure | E>;
  }
>()('environment/SecretStore') {}

export const layerMemory = Layer.sync(SecretStore, () => {
  const secrets = new Map<string, Redacted.Redacted<string>>();
  return SecretStore.of({
    get: (id) => Effect.sync(() => Option.fromUndefinedOr(secrets.get(id))),
    set: (id, secret) => Effect.sync(() => void secrets.set(id, secret)),
    remove: (id) => Effect.sync(() => void secrets.delete(id)),
    ids: Effect.sync(() => [...secrets.keys()]),
    relist: () => Effect.void,
  });
});

/**
 * The same store, each read and write a span. The span names the operation and never the ID or the secret, so the
 * trace shows how long the protected store took and how it ended.
 */
export const tracedSecrets = (store: SecretStore['Service']): SecretStore['Service'] =>
  SecretStore.of({
    get: (id) => Effect.withSpan(store.get(id), 'secrets.get'),
    set: (id, secret) => Effect.withSpan(store.set(id, secret), 'secrets.set'),
    remove: (id) => Effect.withSpan(store.remove(id), 'secrets.remove'),
    ids: Effect.withSpan(store.ids, 'secrets.ids'),
    relist: (inUse) => Effect.withSpan(store.relist(inUse), 'secrets.relist'),
  });
