import { Context, Layer, Option } from 'effect';
import type { AgentId } from '../client/agents';
import { pictureLoad } from '../client/logo';
import { parameters } from '../client/parameters';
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

export const layer = Layer.effect(
  AgentPictures,
  makeHeldImages<AgentId, PictureOwner>({
    kind: 'picture',
    load: pictureLoad,
    images: (environments, of) => environments.pictures(of),
    wait: Option.some(parameters.pictureWait),
  }),
);
