import { useAtomValue } from '@effect/atom-react';
import { Effect, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect, useEffectEvent } from 'react';
import { appRuntime } from '../runtime/runtime';
import { Session } from '../services/session';

const session = Effect.gen(function* () {
  return yield* Session;
});

/** The session on the active server, as the screens read it. */
export const sessionView = appRuntime.atom(Stream.unwrap(Effect.map(session, ({ view }) => view)));

/** Whether the sign-in prompt is open (adr-004 decision 13). */
export const promptOpen = appRuntime.atom(
  Stream.unwrap(Effect.map(session, ({ prompt }) => prompt)),
);

/** Opens the prompt, as "Sign in again" does. */
export const openPrompt = appRuntime.fn(() =>
  Effect.flatMap(session, (service) => service.openPrompt),
);

/** Closes the prompt, signed in or dismissed. */
export const closePrompt = appRuntime.fn(() =>
  Effect.flatMap(session, (service) => service.closePrompt),
);

/** Signs out and removes the server from the phone (adr-014 decision 11). */
export const signOut = appRuntime.fn(() => Effect.flatMap(session, (service) => service.signOut));

/** Forgets the warning a sign-out left on Welcome. */
export const forgetTokenWarning = appRuntime.fn(() =>
  Effect.flatMap(session, (service) => service.forgetTokenWarning),
);

/**
 * Runs `retry` when the person signs in again while a read shows them signed out, so the screen they return to loads
 * again (adr-004 decision 13). A failed action is not sent again by itself.
 */
export const useRetryOnSignIn = (signedOutShown: boolean, retry: () => void) => {
  const view = useAtomValue(sessionView);
  const signedIn = AsyncResult.isSuccess(view) && view.value.status === 'signed-in';
  const onSignedIn = useEffectEvent(retry);
  useEffect(() => {
    if (signedOutShown && signedIn) onSignedIn();
  }, [signedOutShown, signedIn]);
};

/** The address of the active server, once there is one. */
export const useActiveUrl = () => {
  const view = useAtomValue(sessionView);
  return AsyncResult.isSuccess(view) && view.value.status !== 'none' ? view.value.url : undefined;
};
