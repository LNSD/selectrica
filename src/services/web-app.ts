import { Effect } from 'effect';
import { readCapabilities } from '../client/capabilities';
import { AgentList } from './agents';
import { openOnce } from './page-part';
import { type PlaceId, placeKey } from './workspace-list';

/** Where the server's web app is, as sent, for every page that leads to one of its own. */
export const openWebApp = (place: PlaceId) =>
  Effect.gen(function* () {
    // Any list of the workspace says whether the place is shown. Every page rests on this one.
    const list = yield* AgentList;
    return yield* openOnce({
      place: placeKey(place),
      list: list.view,
      read: Effect.map(readCapabilities, ({ webApp }) => webApp),
    });
  });
