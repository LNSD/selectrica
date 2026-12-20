import { readCapabilities } from '../../src/client/capabilities';
import { readWorkspaces } from '../../src/client/workspaces';
import type { RouteCalls } from './check';

/** The client's own call for each route, as the app makes it. */
export const calls: RouteCalls = { config: readCapabilities, workspaces: readWorkspaces };
