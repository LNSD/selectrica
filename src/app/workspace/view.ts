import { Effect, Option, Stream } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { AgentList } from '../../services/agents';
import { WorkspaceLogos } from '../../services/logos';
import { WorkspaceChoice } from '../../services/workspace';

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

/** Loads the workspace list again. */
export const refreshWorkspaces = appRuntime.fn(() =>
  Effect.flatMap(choice, (service) => service.refresh),
);

/** Chooses a workspace and remembers it on this phone. */
export const chooseWorkspace = appRuntime.fn((id: WorkspaceId) =>
  Effect.flatMap(choice, (service) => service.choose(id)),
);

/** Dismisses the notice of a lost workspace. */
export const dismissLost = appRuntime.fn(() =>
  Effect.flatMap(choice, (service) => service.dismissLost),
);
