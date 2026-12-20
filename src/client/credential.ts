import { Context, Effect, Equivalence, Layer, Option, Redacted, Ref, Scope } from 'effect';

/**
 * The bearer credential every signed-in request carries (adr-004 decision 5). Sign-in (SEL-100 to SEL-102)
 * supplies the real one; until then the development credential does.
 */
export class Credential extends Context.Service<
  Credential,
  { readonly current: Effect.Effect<Option.Option<Redacted.Redacted<string>>> }
>()('client/Credential') {}

/**
 * The sign-in prompt, owned by the sign-in feature: `open` shows it and ends when the prompt closes. Until sign-in
 * lands the prompt closes at once, and the screen shows its signed-out failure with "sign in again".
 */
export class SignInPrompt extends Context.Service<
  SignInPrompt,
  { readonly open: Effect.Effect<void> }
>()('client/SignInPrompt') {}

export const noPrompt = Layer.succeed(SignInPrompt, { open: Effect.void });

/** Where every request signals that its credential was refused (adr-004 decision 13, the signalling only). */
export class RefusedCredential extends Context.Service<
  RefusedCredential,
  { readonly signal: (sentUnder: Option.Option<Redacted.Redacted<string>>) => Effect.Effect<void> }
>()('client/RefusedCredential') {}

const sameCredential = Option.makeEquivalence(Redacted.makeEquivalence(Equivalence.String));

/**
 * A signal stamped with a credential that is no longer current is ignored; signals for the current one that arrive
 * while the prompt is open join it, so the user is asked once (FR-074).
 */
export const refusedCredentialLayer = Layer.effect(
  RefusedCredential,
  Effect.gen(function* () {
    const credential = yield* Credential;
    const prompt = yield* SignInPrompt;
    const scope = yield* Scope.Scope;
    const promptOpen = yield* Ref.make(false);
    return RefusedCredential.of({
      signal: (sentUnder) =>
        Effect.gen(function* () {
          if (!sameCredential(sentUnder, yield* credential.current)) return;
          // True only for the signal that opens the prompt; later ones join it.
          const first = yield* Ref.modify(promptOpen, (isOpen) => [!isOpen, true]);
          if (first)
            yield* Effect.forkIn(Effect.ensuring(prompt.open, Ref.set(promptOpen, false)), scope);
        }),
    });
  }),
);
