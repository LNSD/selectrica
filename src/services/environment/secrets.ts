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
    readonly ids: Effect.Effect<ReadonlyArray<string>, SecretFailure>;
  }
>()('environment/SecretStore') {}

export const layerMemory = Layer.sync(SecretStore, () => {
  const secrets = new Map<string, Redacted.Redacted<string>>();
  return SecretStore.of({
    get: (id) => Effect.sync(() => Option.fromUndefinedOr(secrets.get(id))),
    set: (id, secret) => Effect.sync(() => void secrets.set(id, secret)),
    remove: (id) => Effect.sync(() => void secrets.delete(id)),
    ids: Effect.sync(() => [...secrets.keys()]),
  });
});
