import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Effect, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useState } from 'react';
import { appRuntime } from '../../runtime/runtime';
import { type Draft, Session } from '../../services/session';

const keptDraft = appRuntime.atom(
  Effect.gen(function* () {
    return yield* (yield* Session).draft;
  }),
);

const keepEmail = appRuntime.fn((email: string) =>
  Effect.gen(function* () {
    // A typed email is kept with no request time until a code is asked for.
    yield* (yield* Session).saveDraft({ email });
  }),
);

/**
 * The email kept on the phone until sign-in succeeds (adr-014 decision 16): hands what an earlier run kept to
 * `restore`, once, and returns how to keep a typed email.
 */
export const useEmailDraft = (restore: (kept: Draft) => void) => {
  const kept = useAtomValue(keptDraft);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (restored || !AsyncResult.isSuccess(kept)) return;
    setRestored(true);
    if (Option.isSome(kept.value)) restore(kept.value.value);
  }, [kept, restored, restore]);
  return useAtomSet(keepEmail);
};
