import { useAtomValue } from '@effect/atom-react';
import { Effect, Stream } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { appRuntime } from '../runtime/runtime';
import { ConnectionStatus } from '../services/connection-status';

const connectionStatus = appRuntime.atom(
  Stream.unwrap(
    Effect.gen(function* () {
      const { status } = yield* ConnectionStatus;
      return status;
    }),
  ),
);

/** The app's connection to the current server, as every screen reads it. Undefined until the first status is read. */
export const useConnectionStatus = () => {
  const result = useAtomValue(connectionStatus);
  return AsyncResult.isSuccess(result) ? result.value : undefined;
};
