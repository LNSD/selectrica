import { useAtomValue } from '@effect/atom-react';
import { Duration, Effect, Option, Stream } from 'effect';
import { AsyncResult, Atom } from 'effect/reactivity';
import { LiveConnection, type LiveState } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { AgentList, type AgentsView } from '../../services/agents';
import { AgentPictures } from '../../services/pictures';

const list = Effect.gen(function* () {
  return yield* AgentList;
});

/** The agents of the chosen workspace, as the screen reads them. */
export const agentsView = appRuntime.atom(Stream.unwrap(Effect.map(list, ({ view }) => view)));

/** The image file of each agent of the chosen workspace whose picture the phone holds. */
export const agentPictures = appRuntime.atom(
  Stream.unwrap(Effect.map(AgentPictures, ({ view }) => view)),
);

/**
 * Loads the chosen workspace's agents again because the person asks, and dials at once when live updates are waiting to
 * reconnect. Its result is the time that held the tap back, if any.
 */
export const refreshAgents = appRuntime.fn(() =>
  Effect.gen(function* () {
    yield* (yield* LiveConnection).reconnectNow;
    return yield* (yield* list).refresh;
  }),
);

/** The live connection's state, none while no workspace is open. */
const liveState = appRuntime.atom(
  Stream.unwrap(Effect.map(LiveConnection, ({ changes }) => changes)),
);

/**
 * How long the list may be out of date before its date shows, so a drop the app recovers from shows nothing. A
 * starting value, to be tuned on a device.
 */
export const dateDelay = Duration.seconds(5);

type Live = Option.Option<LiveState>;

/** Whether the list may be out of date for now: a reload is due, or live updates do not run. */
const isWaiting = (ready: Extract<AgentsView, { status: 'ready' }>, live: Live) =>
  ready.behind || !Option.exists(live, ({ state }) => state === 'running');

/** The workspace whose list may be out of date for now, if any. */
const waitingWorkspace = Atom.make((get) => {
  const view = AsyncResult.getOrElse(get(agentsView), () => undefined);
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

/**
 * The agents of the workspace a screen names, none while a switch to it lands, so another's never show under its name.
 * `savedCopy` is whether they are a saved copy rather than the current list, which their date then says. A failed load,
 * or live updates that will not come back by themselves, say so at once; a drop or a reload still running only once it
 * has lasted `dateDelay`.
 */
export const useAgentsOf = (workspace: WorkspaceId) => {
  const result = useAtomValue(agentsView);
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
  return { ready, savedCopy };
};
