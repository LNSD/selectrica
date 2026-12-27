import { Context, Layer, Option } from 'effect';
import type { AccountId } from '../client/account';
import { personPictureLoad } from '../client/image';
import type { AccountOwner } from './environment/environments';
import { type HeldImages, makeHeldImages } from './held-images';

/** Whose picture this is: an account on a server, in one life of its data. */
export interface PersonPictureOwner extends AccountOwner {
  readonly generation: number;
}

/**
 * The signed-in person's own picture (adr-019 decision 13), under their account's ID. `person.ts` says whose it is and
 * gives its address after each read of the account; a screen reads only what the phone holds.
 */
export class PersonPicture extends Context.Service<
  PersonPicture,
  Pick<HeldImages<AccountId, PersonPictureOwner>, 'view' | 'show' | 'listed'>
>()('account/PersonPicture') {}

export const layer = Layer.effect(
  PersonPicture,
  makeHeldImages<AccountId, PersonPictureOwner>({
    kind: 'person-picture',
    load: personPictureLoad,
    images: (environments, of) => environments.personPicture(of),
    wait: Option.none(),
  }),
);
