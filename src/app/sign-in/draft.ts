import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Effect, Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { appRuntime } from '../../runtime/runtime';
import { type Draft, Session, type SignInServer } from '../../services/session';
import { type FormServer, sessionOn } from './completion';

const readDraft = (on: SignInServer) =>
  Effect.gen(function* () {
    return yield* (yield* Session).draft(on);
  });

const keepEmail = appRuntime.fn(
  ({ form, email }: { readonly form: FormServer; readonly email: string }) =>
    Effect.gen(function* () {
      // Kept only for the server it was typed for.
      yield* sessionOn(form);
      // A typed email is kept with no request time until a code is asked for.
      yield* (yield* Session).saveDraft(form.on, { email });
    }),
);

/** The email and code request kept on the phone when the page opened; undefined until they are read. */
export const useKeptDraft = (on: SignInServer) => {
  const [keptDraft] = useState(() => appRuntime.atom(readDraft(on)));
  const kept = useAtomValue(keptDraft);
  return AsyncResult.isSuccess(kept) ? kept.value : undefined;
};

/**
 * The email kept on the phone until sign-in succeeds (adr-014 decision 16): hands what an earlier run kept to
 * `restore`, once and only while nothing was typed, and returns how to keep a typed email. Clearing the field is
 * typing too, so a read that ends late never puts back what the person removed. Each form reads its own server's: the
 * form of the server in use stays open beneath the one of its replacement.
 */
export const useEmailDraft = (form: FormServer, restore: (kept: Draft) => void) => {
  const kept = useKeptDraft(form.on);
  const keep = useAtomSet(keepEmail);
  // A ref, not state: an edit counts at once, even when the read has ended and its effect has yet to run.
  const settled = useRef(false);
  const onKept = useEffectEvent(restore);
  useEffect(() => {
    if (settled.current || kept === undefined) return;
    settled.current = true;
    if (Option.isSome(kept)) onKept(kept.value);
  }, [kept]);
  return (email: string) => {
    settled.current = true;
    // Leaving the form interrupts this at its first asynchronous step, so nothing may wait before the draft's write starts:
    // the last keystroke would be lost.
    keep({ form, email });
  };
};
