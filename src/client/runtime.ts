import { Layer } from 'effect';
import type { HttpClient } from 'effect/http';
import type { KeyValueStore } from 'effect/persistence';
import { Atom } from 'effect/reactivity';
import * as DeviceStore from '../environment/device-store';
import * as Environments from '../environment/environments';
import * as Secrets from '../environment/secrets';
import * as Credential from './credential';
import { devCredentialLayer } from './dev-credential';
import { devServerUrl } from './dev-server';
import { identityLayer, noRedirectLayer } from './device';
import * as LastFailure from './last-failure';
import type { NoRedirectClient } from './no-redirect';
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

/** The client's services and the no-redirect client the server check runs on. */
export type AppClient = ClientServices | NoRedirectClient;

/** Everything a screen reaches: the client's services, app storage and the servers kept in it. */
export type AppServices = AppClient | KeyValueStore.KeyValueStore | Environments.Environments;

/** The client's services over `fetch`, as the app runs them. */
export const liveClient: Layer.Layer<AppClient> = Layer.mergeAll(
  Transport.layer.pipe(Layer.provide(identityLayer)),
  // Multica Cloud in a release build, until a stored server is read; see devServerUrl.
  Server.layer(devServerUrl),
  LastFailure.layer,
  Credential.refusedCredentialLayer.pipe(
    Layer.provideMerge(devCredentialLayer),
    Layer.provide(Credential.noPrompt),
  ),
  noRedirectLayer,
);

/**
 * The app's services from the client's and a store. Credentials stay in memory until sign-in brings the phone's
 * protected store; nothing in setup writes one (adr-014 decision 7).
 */
export const appServices = (
  client: Layer.Layer<AppClient>,
  store: Layer.Layer<KeyValueStore.KeyValueStore>,
): Layer.Layer<AppServices> =>
  Environments.layer.pipe(
    Layer.provideMerge(Layer.mergeAll(client, store, Secrets.layerMemory)),
    Layer.orDie,
  );

/**
 * The one runtime every screen's client call runs on, built once per atom registry (adr-004 decision 24). It is
 * kept alive: the client's state, such as the current server, outlives every screen, and only the screen's own
 * reads stop when it leaves.
 */
export const appRuntime = Atom.runtime(appServices(liveClient, DeviceStore.layer)).pipe(
  Atom.keepAlive,
);
