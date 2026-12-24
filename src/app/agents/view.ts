import { useAtomValue } from '@effect/atom-react';
import { Duration, Effect, Option, Stream } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useState } from 'react';
import { LiveConnection } from '../../client/live';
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

/**
 * Whether `waiting` has held for `dateDelay` without a break for the same `key`, so another workspace or account starts
 * its own wait.
 */
export const useLasting = (waiting: boolean, key: string | undefined) => {
  const [late, setLate] = useState<string>();
  useEffect(() => {
    setLate(undefined);
    if (!waiting) return;
    const timer = setTimeout(() => setLate(key), Duration.toMillis(dateDelay));
    return () => clearTimeout(timer);
  }, [waiting, key]);
  return waiting && late !== undefined && late === key;
};

/**
 * Whether the shown agents are a saved copy rather than the current list, which their date then says. A failed load,
 * or live updates that will not come back by themselves, say so at once; a drop or a reload still running only once
 * it has lasted `dateDelay`.
 */
export const useSavedCopy = (view: Extract<AgentsView, { status: 'ready' }> | undefined) => {
  const result = useAtomValue(liveState);
  const live = AsyncResult.isSuccess(result) ? Option.getOrUndefined(result.value) : undefined;
  const settled = view !== undefined && (Option.isSome(view.failure) || live?.state === 'stopped');
  const waiting = view !== undefined && (view.behind || live?.state !== 'running');
  const lasting = useLasting(waiting, view?.workspace);
  return settled || lasting;
};
