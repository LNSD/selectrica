import { Context, Effect, Layer, Option } from 'effect';
import { logoLoad } from '../client/image';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { Workspace, WorkspaceId } from '../client/workspaces';
import type { AccountOwner } from './environment/environments';
import { type HeldImages, makeHeldImages } from './held-images';

/** Whose logos these are: an account on a server, in one life of its data. */
export interface LogoOwner extends AccountOwner {
  readonly generation: number;
}

/**
 * The logos of the shown account's workspaces (adr-019). `WorkspaceChoice` says whose they are and gives each list it
 * loads; a screen reads only what the phone holds.
 */
export class WorkspaceLogos extends Context.Service<
  WorkspaceLogos,
  Pick<HeldImages<WorkspaceId, LogoOwner>, 'view' | 'show'> & {
    /** Takes a loaded list. Only a complete one says that a workspace is gone. */
    readonly listed: (
      owner: LogoOwner,
      entries: ReadonlyArray<Workspace | UnreadableItem>,
    ) => Effect.Effect<void>;
  }
>()('workspace/WorkspaceLogos') {}

export const layer = Layer.effect(
  WorkspaceLogos,
  Effect.map(
    makeHeldImages<WorkspaceId, LogoOwner>({
      kind: 'logo',
      load: logoLoad,
      images: (environments, of) => environments.logos(of),
      wait: Option.none(),
    }),
    ({ view, show, listed }) => ({
      view,
      show,
      listed: (owner, entries) => {
        const readable = entries.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
        return listed(owner, {
          items: readable.map(({ id, avatar_url }) => ({ id, address: avatar_url ?? '' })),
          complete: readable.length === entries.length,
          removes: true,
        });
      },
    }),
  ),
);
