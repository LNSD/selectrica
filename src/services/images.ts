import { Layer } from 'effect';
import * as ImageSlots from './image-slots';
import * as WorkspaceLogos from './logos';
import * as AgentPictures from './pictures';

/** The workspace logos and the agent pictures, loading in one set of places between them (adr-020 decision 8). */
export const layer = Layer.mergeAll(WorkspaceLogos.layer, AgentPictures.layer).pipe(
  Layer.provide(ImageSlots.layer),
);
