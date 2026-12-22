import { Effect, type Option, type Redacted, Schema } from 'effect';
import type { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../../client/account';
import { type EnvironmentKey, environmentPrefix, records, type StorageFailure } from './record';
import { type SecretFailure, type SecretStore, tracedSecrets } from './secrets';

/**
 * How a sign-in was made: a session returned for an emailed code, which is renewed, or a pasted personal access token,
 * which is not and is withdrawn at sign-out (adr-014 decisions 2 to 5 and 11).
 */
export const SignInKind = Schema.Literals(['session', 'token']);
export type SignInKind = typeof SignInKind.Type;

/** What is known of a sign-in besides its secret: how it was made and the server-issued account it signs in. */
export interface SignInDetails {
  readonly kind: SignInKind;
  readonly account: AccountId;
}

// `kind` and `account` arrived after the first format, which only setup could write and never did; a reference
// without them is read as a sign-in that cannot be used, so it opens signed-out recovery.
const SignInReference = Schema.Struct({
  id: Schema.String,
  kind: Schema.optionalKey(SignInKind),
  account: Schema.optionalKey(AccountId),
});
type SignInReference = typeof SignInReference.Type;

/** Names a secret by the server that issued it and the sign-in it belongs to (adr-014 decision 1). */
export interface SecretName {
  readonly environment: EnvironmentKey;
  readonly signIn: string;
}

/**
 * Where a server's sign-in is stored: its reference in app storage, its secret in the protected store. Each operation
 * is one step with no lock and no recovery of its own; `Environments` orders them, and nothing else may call them.
 */
interface Credentials {
  /** The server's saved sign-in, without its secret; none when absent or unreadable. */
  readonly reference: (
    environment: EnvironmentKey,
  ) => Effect.Effect<Option.Option<SignInReference>, StorageFailure>;
  readonly setReference: (
    environment: EnvironmentKey,
    reference: SignInDetails & { readonly id: string },
  ) => Effect.Effect<void, StorageFailure>;
  readonly removeReference: (environment: EnvironmentKey) => Effect.Effect<void, StorageFailure>;
  /** The secret: none when missing. A protected store that cannot be read fails instead. */
  readonly secret: (
    name: SecretName,
  ) => Effect.Effect<Option.Option<Redacted.Redacted<string>>, SecretFailure>;
  readonly setSecret: (
    name: SecretName,
    secret: Redacted.Redacted<string>,
  ) => Effect.Effect<void, SecretFailure>;
  readonly removeSecret: (name: SecretName) => Effect.Effect<void, SecretFailure>;
  readonly removeSecretsExcept: (
    kept: ReadonlyArray<SecretName>,
  ) => Effect.Effect<void, SecretFailure>;
}

const referenceKey = (environment: EnvironmentKey) => `${environmentPrefix(environment)}sign-in`;
const secretId = ({ environment, signIn }: SecretName) => `${environment}/${signIn}`;

export const credentialsIn = (
  store: KeyValueStore.KeyValueStore,
  secretStore: SecretStore['Service'],
): Credentials => {
  const references = records(store, SignInReference);
  const secrets = tracedSecrets(secretStore);
  return {
    reference: (environment) => references.get(referenceKey(environment)),
    setReference: (environment, reference) => references.set(referenceKey(environment), reference),
    removeReference: (environment) => references.remove(referenceKey(environment)),
    secret: (name) => secrets.get(secretId(name)),
    setSecret: (name, secret) => secrets.set(secretId(name), secret),
    removeSecret: (name) => secrets.remove(secretId(name)),
    removeSecretsExcept: (kept) =>
      Effect.gen(function* () {
        const keptIds = new Set(kept.map(secretId));
        for (const id of yield* secrets.ids) {
          if (!keptIds.has(id)) yield* secrets.remove(id);
        }
      }),
  };
};
