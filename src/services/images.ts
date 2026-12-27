import { Layer } from 'effect';
import * as ImageSlots from './image-slots';
import * as WorkspaceLogos from './logos';
import * as PersonPicture from './person-picture';
import * as AgentPictures from './pictures';

/** The logos, the person's picture and the agent pictures, loading in one set of places (adr-020 decision 8). */
export const layer = Layer.mergeAll(
  WorkspaceLogos.layer,
  PersonPicture.layer,
  AgentPictures.layer,
).pipe(Layer.provide(ImageSlots.layer));
