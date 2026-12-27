import { useAtomValue } from '@effect/atom-react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useState } from 'react';
import { appRuntime } from '../../runtime/runtime';
import { keptAddress } from '../../services/server-choice';

/**
 * The self-hosted address kept on this phone when the screen opened, empty when there is none; undefined until it is
 * read. Each opening reads it again, so choosing Multica Cloud in between leaves nothing of an earlier address.
 */
export const useKeptAddress = () => {
  const [kept] = useState(() => appRuntime.atom(keptAddress));
  const result = useAtomValue(kept);
  return AsyncResult.isSuccess(result) ? result.value : undefined;
};
