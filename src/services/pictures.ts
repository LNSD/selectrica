import { Context, Layer, Option } from 'effect';
import type { AgentId } from '../client/agents';
import { pictureLoad } from '../client/image';
import { parameters } from '../client/parameters';
import type { SquadId } from '../client/squads';
import type { WorkspaceOwner } from './environment/environments';
import { type HeldImages, makeHeldImages } from './held-images';

/** Whose pictures these are: a workspace of an account on a server, in one life of its data. */
export interface PictureOwner extends WorkspaceOwner {
  readonly generation: number;
}

/**
 * The pictures of the shown workspace's agents (adr-020). `AgentList` says which workspace that is and gives each list
 * it loads; a screen reads only what the phone holds.
 */
export class AgentPictures extends Context.Service<
  AgentPictures,
  HeldImages<AgentId, PictureOwner>
>()('agents/AgentPictures') {}

/** The pictures of the shown workspace's squads, by the same rules, which `SquadList` gives its lists. */
export class SquadPictures extends Context.Service<
  SquadPictures,
  HeldImages<SquadId, PictureOwner>
>()('squads/SquadPictures') {}

const agentLayer = Layer.effect(
  AgentPictures,
  makeHeldImages<AgentId, PictureOwner>({
    kind: 'picture',
    load: pictureLoad,
    images: (environments, of) => environments.pictures(of),
    wait: Option.some(parameters.pictureWait),
  }),
);

const squadLayer = Layer.effect(
  SquadPictures,
  makeHeldImages<SquadId, PictureOwner>({
    kind: 'picture',
    load: pictureLoad,
    images: (environments, of) => environments.squadPictures(of),
    wait: Option.some(parameters.pictureWait),
  }),
);

export const layer = Layer.mergeAll(agentLayer, squadLayer);
