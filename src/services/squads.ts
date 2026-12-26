import { Context, Layer } from 'effect';
import { readSquads, type Squad } from '../client/squads';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { makeWorkspaceList, type WorkspaceList } from './workspace-list';

/** The names of a workspace's squads and when they loaded, to name who runs an autopilot. */
export interface SquadCopy {
  readonly squads: ReadonlyArray<Squad>;
  readonly loadedAt: number;
}

const toCopy = (entries: ReadonlyArray<Squad | UnreadableItem>, loadedAt: number): SquadCopy => ({
  squads: entries.flatMap((entry) => (isUnreadable(entry) ? [] : [entry])),
  loadedAt,
});

export class SquadList extends Context.Service<
  SquadList,
  Pick<WorkspaceList<SquadCopy>, 'view' | 'refresh'>
>()('squads/SquadList') {}

/** The kind of live event after which a squad's name may differ. */
const reloadKinds = ['squad'];

/** The squads of the chosen workspace by name, held only while the app runs, as the autopilots are. */
export const layer = Layer.effect(
  SquadList,
  makeWorkspaceList({
    name: 'squad',
    read: readSquads,
    toCopy,
    reloadKinds,
    retriesFirstLoad: true,
  }),
);
