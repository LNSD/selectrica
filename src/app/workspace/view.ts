import { Duration, Effect, Option, Stream } from 'effect';
import { useEffect, useState } from 'react';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { AgentList } from '../../services/agents';
import { WorkspaceLogos } from '../../services/logos';
import { WorkspaceChoice, type WorkspaceView } from '../../services/workspace';
import { dateDelay } from '../request-state/list-view';

const choice = Effect.gen(function* () {
  return yield* WorkspaceChoice;
});

/** The workspaces of the signed-in account and the one chosen, as the screens read them. */
export const workspaceView = appRuntime.atom(Stream.unwrap(Effect.map(choice, ({ view }) => view)));

/** The image file of each workspace whose logo the phone holds. */
export const workspaceLogos = appRuntime.atom(
  Stream.unwrap(Effect.map(WorkspaceLogos, ({ view }) => view)),
);

/**
 * The listed workspaces whose agents the app has loaded. The phone's copies are read when the list or the choice
 * changes, which misses one saved after that, so the shown workspace counts as soon as its agents are on screen.
 */
export const keptWorkspaces = appRuntime.atom(
  Stream.unwrap(
    Effect.gen(function* () {
      const { view } = yield* WorkspaceChoice;
      const { kept, view: agents } = yield* AgentList;
      const onPhone = Stream.mapEffect(view, (shown) =>
        shown.status === 'ready' && Option.isSome(shown.snapshot)
          ? kept(
              shown.owner,
              shown.snapshot.value.copy.workspaces.map(({ id }) => id),
            )
          : Effect.succeed<ReadonlySet<WorkspaceId>>(new Set()),
      );
      return Stream.zipLatestWith(
        onPhone,
        agents,
        (ids, shown): ReadonlySet<WorkspaceId> =>
          shown.status === 'ready' && Option.isSome(shown.copy)
            ? new Set([...ids, shown.workspace])
            : ids,
      );
    }),
  ),
);

const refresh = () => Effect.flatMap(choice, (service) => service.refresh);

/** Loads the workspace list again because the app asks, as when the picker opens. */
export const refreshWorkspaces = appRuntime.fn(refresh);

/**
 * Loads the workspace list again because the person asks. Its result is the time that held the tap back, if any. Apart
 * from `refreshWorkspaces`, so a load the app asked for never says that a tap was not sent.
 */
export const tryWorkspacesAgain = appRuntime.fn(refresh);

/**
 * Whether `waiting` has held for `dateDelay` without a break for the same `key`, so another workspace or account starts
 * its own wait.
 */
const useLasting = (waiting: boolean, key: string | undefined) => {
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
 * Whether the shown list is a saved one rather than the current one, which its date then says, as for the agents: a
 * failed load or a sign-in that can load nothing says so at once; a gap or a load still running only once it lasted.
 */
export const useSavedList = (view: Extract<WorkspaceView, { status: 'ready' }> | undefined) => {
  const lasting = useLasting(
    view !== undefined && (view.behind || view.refreshing),
    view === undefined ? undefined : `${view.owner.environment}/${view.owner.account}`,
  );
  return view !== undefined && (Option.isSome(view.failure) || !view.owner.signedIn || lasting);
};

/** Chooses a workspace and remembers it on this phone. */
export const chooseWorkspace = appRuntime.fn((id: WorkspaceId) =>
  Effect.flatMap(choice, (service) => service.choose(id)),
);

/** Dismisses the notice of a lost workspace. */
export const dismissLost = appRuntime.fn(() =>
  Effect.flatMap(choice, (service) => service.dismissLost),
);
