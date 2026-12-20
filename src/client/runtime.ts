import { Layer } from 'effect';
import type { HttpClient } from 'effect/http';
import { Atom } from 'effect/reactivity';
import { identityLayer } from './device';
import * as LastFailure from './last-failure';
import * as Server from './server';
import * as Transport from './transport';

/** The services a client call needs: the transport, the current server and the last-failure record. */
export type ClientServices = HttpClient.HttpClient | Server.Server | LastFailure.LastFailure;

/** The client's services over `fetch`, as the app runs them. */
export const liveClient: Layer.Layer<ClientServices> = Layer.mergeAll(
  Transport.layer.pipe(Layer.provide(identityLayer)),
  Server.layer(),
  LastFailure.layer,
);

/**
 * The one runtime every screen's client call runs on, built once per atom registry (adr-004 decision 24). It is
 * kept alive: the client's state, such as the current server, outlives every screen, and only the screen's own
 * reads stop when it leaves.
 */
export const appRuntime = Atom.runtime(liveClient).pipe(Atom.keepAlive);
