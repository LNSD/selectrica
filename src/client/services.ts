import type { HttpClient } from 'effect/http';
import type { Socket } from 'effect/socket';
import type * as Credential from './credential';
import type { ImageClient } from './image';
import type { NoRedirectClient } from './no-redirect';
import type * as Server from './server';
import type { DeviceSignals } from './signals';
import type { ClientIdentity } from './transport';

/**
 * The services a client call needs: the transport, the current server with its record, the credential and where a
 * refused credential is signalled.
 */
export type ClientServices =
  HttpClient.HttpClient | Server.Server | Credential.Credential | Credential.RefusedCredential;

/**
 * What the app's runtime is built over: the transport and the current server with its record, the no-redirect client
 * the server check runs on, the client images load on, the device's signals, and what the live connection dials with: the client's identity and
 * the WebSocket constructor. The credential comes from the sign-in feature on top of them.
 */
export type AppClient =
  | HttpClient.HttpClient
  | Server.Server
  | NoRedirectClient
  | ImageClient
  | DeviceSignals
  | ClientIdentity
  | Socket.WebSocketConstructor;
