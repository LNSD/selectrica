import type { HttpClient } from 'effect/http';
import type * as Credential from './credential';
import type * as LastFailure from './last-failure';
import type { NoRedirectClient } from './no-redirect';
import type * as Server from './server';
import type { DeviceSignals } from './signals';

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

/**
 * What the app's runtime is built over: the transport and the current server, the last-failure record, the
 * no-redirect client the server check runs on and the device's signals. The credential comes from the sign-in
 * feature on top of them.
 */
export type AppClient =
  | HttpClient.HttpClient
  | Server.Server
  | LastFailure.LastFailure
  | NoRedirectClient
  | DeviceSignals;
