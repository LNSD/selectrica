import { useAtomValue } from '@effect/atom-react';
import { Effect, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { createContext, useContext } from 'react';
import type { Failure } from '../../client/failure';
import { appRuntime } from '../../runtime/runtime';
import { checkConnection } from '../../services/connection-check';
import {
  ConnectionStatus,
  isAboutConnection,
  type Problem,
} from '../../services/connection-status';
import { Recovery } from '../../services/recovery';

const connection = Effect.gen(function* () {
  return yield* ConnectionStatus;
});

const connectionStatus = appRuntime.atom(
  Stream.unwrap(Effect.map(connection, ({ status }) => status)),
);

/** The app's connection to the current server, as every screen reads it. */
export const useConnectionStatus = () => {
  const result = useAtomValue(connectionStatus);
  return AsyncResult.isSuccess(result) ? result.value : undefined;
};

/**
 * The Connection screen's check, which leaving the screen stops. Only one that passes whole brings the rest of the app
 * up to date, once it has ended, so until then every list shows what it did. Concurrent, as a second call would
 * otherwise stop the check that runs; the status refuses it instead.
 */
export const checkNow = appRuntime.fn(
  () =>
    Effect.gen(function* () {
      const { check } = yield* connection;
      const { recover } = yield* Recovery;
      const end = yield* check(checkConnection);
      if (Option.exists(end, ({ _tag }) => _tag === 'Passed')) yield* recover;
    }),
  { concurrent: true },
);

/** The bar's "Try again". Concurrent, as a second call would otherwise stop the try that runs; it is refused instead. */
export const tryAgain = appRuntime.fn(() => Effect.flatMap(Recovery, ({ recover }) => recover), {
  concurrent: true,
});

/** The person has seen that the connection is back. */
export const toldConnected = appRuntime.fn(() =>
  Effect.flatMap(connection, (service) => service.toldConnected),
);

/** The problem the connection notice tells on this screen, none on one that has no notice. */
export const ToldProblemContext = createContext<Problem | undefined>(undefined);

/** For the shared request UI alone: the problem already told, which it then neither repeats nor offers to try again. */
export const useToldProblem = () => useContext(ToldProblemContext);

/** The failure a screen still has to tell itself while `problem` is told over it. */
export const leftToTell = (failure: Option.Option<Failure>, problem: Problem | undefined) =>
  problem === undefined ? failure : Option.filter(failure, ({ kind }) => !isAboutConnection(kind));
