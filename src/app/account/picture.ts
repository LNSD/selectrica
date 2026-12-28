import { useAtomValue } from '@effect/atom-react';
import { Effect, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import type { AccountId } from '../../client/account';
import { appRuntime } from '../../runtime/runtime';
import { PersonPicture } from '../../services/person-picture';

const personPicture = appRuntime.atom(
  Stream.unwrap(
    Effect.gen(function* () {
      return (yield* PersonPicture).view;
    }),
  ),
);

/** The image file of an account's person, once the phone holds one. Another account's is never returned. */
export const usePersonPicture = (account: AccountId) => {
  const held = useAtomValue(personPicture);
  return AsyncResult.isSuccess(held) ? held.value.get(account) : undefined;
};
