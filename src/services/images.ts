import { Layer } from 'effect';
import * as ImageSlots from './image-slots';
import * as WorkspaceLogos from './logos';
import * as PersonPicture from './person-picture';
import * as Pictures from './pictures';

/**
 * The logos, the person's picture and the pictures of agents and squads, loading in one set of places (adr-020
 * decision 8).
 */
export const layer = Layer.mergeAll(WorkspaceLogos.layer, PersonPicture.layer, Pictures.layer).pipe(
  // The images of conversations load in them too.
  Layer.provideMerge(ImageSlots.layer),
);
