import { Effect } from 'effect';
import { readCapabilities } from '../../src/client/capabilities';
import { Server } from '../../src/client/server';
import { readWorkspaces } from '../../src/client/workspaces';
import { readReadiness } from '../../src/setup/check';
import type { RouteCalls } from './check';

/** The client's own call for each route, as the app makes it. */
export const calls: RouteCalls = {
  config: readCapabilities,
  workspaces: readWorkspaces,
  // The setup check's readiness read, against the server the exchange names.
  readiness: Effect.gen(function* () {
    return yield* readReadiness((yield* (yield* Server).current).url);
  }),
};
