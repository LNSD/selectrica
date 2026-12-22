import { Effect, Stream } from 'effect';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { WorkspaceChoice } from '../../services/workspace';

const choice = Effect.gen(function* () {
  return yield* WorkspaceChoice;
});

/** The workspaces of the signed-in account and the one chosen, as the screens read them. */
export const workspaceView = appRuntime.atom(Stream.unwrap(Effect.map(choice, ({ view }) => view)));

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
