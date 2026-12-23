import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Effect, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useRef, useState } from 'react';
import { appRuntime } from '../../runtime/runtime';
import { type Draft, Session, type SignInServer } from '../../services/session';

const readDraft = (on: SignInServer) =>
  Effect.gen(function* () {
    return yield* (yield* Session).draft(on);
  });

const keepEmail = appRuntime.fn(
  ({ on, email }: { readonly on: SignInServer; readonly email: string }) =>
    Effect.gen(function* () {
      // A typed email is kept with no request time until a code is asked for.
      yield* (yield* Session).saveDraft(on, { email });
    }),
);

/**
 * The email kept on the phone until sign-in succeeds (adr-014 decision 16): hands what an earlier run kept to
 * `restore`, once and only while nothing was typed, and returns how to keep a typed email. Clearing the field is
 * typing too, so a read that ends late never puts back what the person removed. Each form reads its own server's: the
 * form of the server in use stays open beneath the one of its replacement.
 */
export const useEmailDraft = (on: SignInServer, restore: (kept: Draft) => void) => {
  const [keptDraft] = useState(() => appRuntime.atom(readDraft(on)));
  const kept = useAtomValue(keptDraft);
  const keep = useAtomSet(keepEmail);
  // A ref, not state: an edit counts at once, even when the read has ended and its effect has yet to run.
  const settled = useRef(false);
  useEffect(() => {
    if (settled.current || !AsyncResult.isSuccess(kept)) return;
    settled.current = true;
    if (Option.isSome(kept.value)) restore(kept.value.value);
  }, [kept, restore]);
  return (email: string) => {
    settled.current = true;
    keep({ on, email });
  };
};
