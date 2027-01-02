import { useAtomValue } from '@effect/atom-react';
import { Duration, Effect, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { LiveConnection, type LiveState } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import type { ListView, ReadyList } from '../../services/workspace-list';

/** The live connection's state, none while no workspace is open. */
const liveState = appRuntime.atom(
  Stream.unwrap(Effect.map(LiveConnection, ({ changes }) => changes)),
);

/**
 * How long a list may be out of date before its date shows, so a drop the app recovers from shows nothing. A
 * starting value, to be tuned on a device.
 */
export const dateDelay = Duration.seconds(5);

type Live = Option.Option<LiveState>;

const isRunning = (live: Live) => Option.exists(live, ({ state }) => state === 'running');

/** Whether a list may be out of date for now: a reload is due, or live updates do not run. */
const isWaiting = (ready: ReadyList<unknown>, live: Live) => ready.behind || !isRunning(live);

/**
 * Makes the hook that reads one list of a workspace: that of the workspace a screen names, none while it names none or a
 * switch to it lands, so another's never shows under its name. `savedCopy` is whether it is a saved copy rather than the current
 * list, which its date then says. A failed load, or live updates that will not come back by themselves, say so at once;
 * a drop or a reload still running only once it has lasted `dateDelay`. `isLive` is whether live updates run now.
 */
export const makeListHook = <C, E>(
  listView: Atom.Atom<AsyncResult.AsyncResult<ListView<C>, E>>,
) => {
  /** The workspace whose list may be out of date for now, if any. */
  const waitingWorkspace = Atom.make((get) => {
    const view = AsyncResult.getOrElse(get(listView), () => undefined);
    const live = AsyncResult.getOrElse(get(liveState), () => Option.none<LiveState>());
    return view?.status === 'ready' && isWaiting(view, live) ? view.workspace : undefined;
  });

  /**
   * The workspace whose list has been waiting for `dateDelay` without a break, if any. Counted once for every screen, so
   * one opened during the wait agrees with the one under it. It follows the view at once, never a step behind.
   */
  const lateWorkspace = Atom.make((get): WorkspaceId | undefined => {
    const waiting = get(waitingWorkspace);
    if (waiting === undefined) return undefined;
    const timer = setTimeout(() => get.setSelf(waiting), Duration.toMillis(dateDelay));
    get.addFinalizer(() => clearTimeout(timer));
    return undefined;
  });

  return (workspace: WorkspaceId | undefined) => {
    const result = useAtomValue(listView);
    const liveResult = useAtomValue(liveState);
    const late = useAtomValue(lateWorkspace);
    const view = AsyncResult.isSuccess(result) ? result.value : undefined;
    const ready = view?.status === 'ready' && view.workspace === workspace ? view : undefined;
    const live: Live = AsyncResult.isSuccess(liveResult) ? liveResult.value : Option.none();
    const savedCopy =
      ready !== undefined &&
      (Option.isSome(ready.failure) ||
        Option.exists(live, ({ state }) => state === 'stopped') ||
        late === workspace);
    return { ready, savedCopy, isLive: isRunning(live) };
  };
};
