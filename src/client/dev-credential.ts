import { Effect, Layer, Option, Redacted } from 'effect';
import { Credential } from './credential';

/**
 * Development only: the token in `EXPO_PUBLIC_MULTICA_DEV_TOKEN` when the app is built, never committed. Sign-in
 * (SEL-100 to SEL-102) replaces it. In a release build `__DEV__` is false, so the bundler drops the token and
 * this layer supplies none.
 */
export const devCredentialLayer = Layer.succeed(Credential, {
  current: Effect.succeed(
    Option.map(
      Option.fromUndefinedOr(__DEV__ ? process.env.EXPO_PUBLIC_MULTICA_DEV_TOKEN : undefined),
      Redacted.make,
    ),
  ),
});
