import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useIsFocused } from '@react-navigation/native';
import { Effect, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect, useState } from 'react';
import { LiveConnection } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { AgentList } from '../../services/agents';
import {
  AutopilotAllowance,
  type AutopilotCopy,
  AutopilotList,
  type KeptAutopilot,
} from '../../services/autopilots';
import { LastShown } from '../../services/last-shown';
import { SquadList } from '../../services/squads';
import { type Place, placeKey } from '../../services/workspace-list';
import { useMembersOf } from '../agents/owner';
import { useClock } from '../clock';
import { useIsCurrentPlace } from '../places/current';
import { makeListHook } from '../request-state/list-view';
import { isRefused } from '../request-state/refusal';
import { useMayBeStale } from '../request-state/saved-data';
import { unnamedRunner } from './messages';
import type { Reading } from './standing';

const useAutopilotList = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(AutopilotList, ({ view }) => view))),
);
const useAllowance = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(AutopilotAllowance, ({ view }) => view))),
);
/** The agents, from the same service as their own screen. */
const useAgents = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(AgentList, ({ view }) => view))),
);
const useSquads = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(SquadList, ({ view }) => view))),
);

/** Loads the autopilots again, with their allowance. Its result is the time that held the autopilots back, if any. */
const loadAgain = Effect.gen(function* () {
  const autopilots = yield* AutopilotList;
  const allowance = yield* AutopilotAllowance;
  const [held] = yield* Effect.all([autopilots.refresh, allowance.refresh], {
    concurrency: 'unbounded',
  });
  return held;
});

/**
 * The same because the person asks, which also loads the squads that name who runs one, and dials at once when live
 * updates are waiting to reconnect. The squads keep themselves current otherwise, and each costs a request.
 */
const loadAsked = Effect.gen(function* () {
  yield* (yield* LiveConnection).reconnectNow;
  const [held] = yield* Effect.all([loadAgain, (yield* SquadList).refresh], {
    concurrency: 'unbounded',
  });
  return held;
});

/** What the list does by itself, when it opens and when a run it does not know of came due. */
export const reloadAutopilots = appRuntime.fn(() => loadAgain);
export const tryAutopilotsAgain = appRuntime.fn(() => loadAsked);
/** The person's pull, apart from the others so that the indicator turns for it alone. */
export const pullAutopilots = appRuntime.fn(() => loadAsked);

/** The autopilots of the workspace a screen names, and what to read them against. */
export const useAutopilotsOf = (workspace: WorkspaceId) => {
  const { ready, savedCopy } = useAutopilotList(workspace);
  // What the phone kept says nothing of now, even before a load has failed.
  const stale = useMayBeStale(savedCopy || ready?.restored === true);
  const allowance = useAllowance(workspace).ready;
  const now = useClock();
  // One that failed to load says nothing of now, so nothing is told from the one before it.
  const until =
    allowance === undefined || Option.isSome(allowance.failure)
      ? undefined
      : Option.getOrUndefined(allowance.copy)?.reachedUntil;
  const heldUntil = until !== undefined && until > now ? until : undefined;
  return {
    ready,
    /** Whether the server tells this person nothing of autopilots, whatever it told before. */
    refused: ready !== undefined && isRefused(ready.failure),
    copy: ready === undefined ? undefined : Option.getOrUndefined(ready.copy),
    readingOf: ({ loadedAt }: AutopilotCopy): Reading => ({ now, loadedAt, stale, heldUntil }),
  };
};

/** Names an agent, a squad or a member of a workspace, by the kind the server gives it; undefined with no name known. */
export const useNames = (workspace: WorkspaceId) => {
  const agents = useAgents(workspace).ready;
  const squads = useSquads(workspace).ready;
  const members = useMembersOf(workspace).ready;
  const agentNames = Option.getOrUndefined(agents?.copy ?? Option.none())?.agents ?? [];
  const squadNames = Option.getOrUndefined(squads?.copy ?? Option.none())?.squads ?? [];
  const memberNames = Option.getOrUndefined(members?.copy ?? Option.none())?.members ?? [];
  return (of: { readonly kind?: string; readonly id: string } | undefined) => {
    const among: ReadonlyArray<{ readonly id: string; readonly name: string }> =
      of?.kind === 'squad'
        ? squadNames
        : of?.kind === 'agent'
          ? agentNames
          : of?.kind === 'member'
            ? memberNames
            : [];
    return among.find(({ id }) => id === of?.id)?.name;
  };
};

/** Names who runs an autopilot, in words when the phone has no name for them. */
export const useRunnerName = (workspace: WorkspaceId) => {
  const nameOf = useNames(workspace);
  return ({ runner }: KeptAutopilot) => nameOf(runner) ?? unnamedRunner(runner?.kind);
};

const lastShown = appRuntime.atom(Stream.unwrap(Effect.map(LastShown, ({ shown }) => shown)));
const recordShown = appRuntime.fn(
  ({ place, loadedAt }: { readonly place: Place; readonly loadedAt: number }) =>
    Effect.flatMap(LastShown, ({ record }) => record(place, loadedAt)),
);

/**
 * When the list on screen was last shown before this visit, undefined on a first one; showing it is then recorded for
 * the next. A visit is to one workspace, and lasts until the person goes to another place or is away from the app past the
 * away limit, so what is new stays marked until then. A list that loads while the app is away, or while another screen
 * covers it, was not shown.
 */
export const useLastVisit = (place: Place, loadedAt: number) => {
  const shown = AsyncResult.getOrElse(useAtomValue(lastShown), () => undefined);
  const record = useAtomSet(recordShown);
  const inFront = useIsFocused();
  const isCurrent = useIsCurrentPlace();
  const key = placeKey(place);
  const current = `${key}/${shown?.returns}`;
  const [visit, setVisit] = useState<{
    readonly of: string;
    readonly since: number | undefined;
  }>();
  // Unknown until the phone's record has been read, and the visit begins only then.
  const last = shown?.times.get(key);
  if (!isCurrent && visit !== undefined) setVisit(undefined);
  if (isCurrent && last !== undefined && visit?.of !== current)
    setVisit({ of: current, since: Option.getOrUndefined(last) });
  const begun = visit?.of === current;
  const isSeen = inFront && begun && shown?.leftAt === undefined;
  useEffect(() => {
    if (isSeen) record({ place, loadedAt });
  }, [isSeen, place, loadedAt, record]);
  return begun ? visit.since : undefined;
};
