import { useAtomSet, useAtomValue } from '@effect/atom-react';
import type { DateTime, Option } from 'effect';
import type { Atom } from 'effect/reactivity';
import type { Failure } from '../../client/failure';
import { openPrompt } from '../session';
import { HeldNotice, heldTap, NotLoaded } from './request-view';

/**
 * In place of one item of a list, while the list it may be in loads or has failed to: `NotLoaded` with the list's own
 * try again, and the time that held the last one back.
 */
export const ListNotLoaded = <E,>({
  of,
  tryAgain,
  loadingText,
  notLoadedText,
}: {
  readonly of: { readonly failure: Option.Option<Failure>; readonly refreshing: boolean };
  readonly tryAgain: Atom.AtomResultFn<void, Option.Option<DateTime.Utc>, E>;
  readonly loadingText: string;
  readonly notLoadedText: string;
}) => {
  const load = useAtomSet(tryAgain);
  const lastTry = useAtomValue(tryAgain);
  const prompt = useAtomSet(openPrompt);
  return (
    <>
      <NotLoaded
        failure={of.failure}
        loading={of.refreshing}
        loadingText={loadingText}
        notLoadedText={notLoadedText}
        onTryAgain={() => load()}
        onSignInAgain={() => prompt()}
      />
      <HeldNotice until={heldTap(lastTry, of.failure)} />
    </>
  );
};
