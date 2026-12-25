import { Effect, Stream } from 'effect';
import { appRuntime } from '../../runtime/runtime';
import { ComputerList } from '../../services/computers';
import { makeListHook } from '../request-state/list-view';

/** The computers of the chosen workspace, as the screens read them. */
export const computersView = appRuntime.atom(
  Stream.unwrap(Effect.map(ComputerList, ({ view }) => view)),
);

/** The computers of the workspace a screen names, and whether they are a saved copy. */
export const useComputersOf = makeListHook(computersView);
