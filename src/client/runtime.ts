import { Layer } from 'effect';
import type { HttpClient } from 'effect/http';
import { Atom } from 'effect/reactivity';
import * as Credential from './credential';
import { devCredentialLayer } from './dev-credential';
import { devServerUrl } from './dev-server';
import { identityLayer } from './device';
import * as LastFailure from './last-failure';
import * as Server from './server';
import * as Transport from './transport';

/**
 * The services a client call needs: the transport, the current server, the last-failure record, the credential and
 * where a refused credential is signalled.
 */
export type ClientServices =
  | HttpClient.HttpClient
  | Server.Server
  | LastFailure.LastFailure
  | Credential.Credential
  | Credential.RefusedCredential;

/** The client's services over `fetch`, as the app runs them. */
export const liveClient: Layer.Layer<ClientServices> = Layer.mergeAll(
  Transport.layer.pipe(Layer.provide(identityLayer)),
  // Multica Cloud in a release build; see devServerUrl.
  Server.layer(devServerUrl),
  LastFailure.layer,
  Credential.refusedCredentialLayer.pipe(
    Layer.provideMerge(devCredentialLayer),
    Layer.provide(Credential.noPrompt),
  ),
);

/**
 * The one runtime every screen's client call runs on, built once per atom registry (adr-004 decision 24). It is
 * kept alive: the client's state, such as the current server, outlives every screen, and only the screen's own
 * reads stop when it leaves.
 */
export const appRuntime = Atom.runtime(liveClient).pipe(Atom.keepAlive);
