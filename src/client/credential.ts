import { Context, Data, type Effect, type Option, type Redacted } from 'effect';
import type { ServerSession } from './server';

/**
 * The phone's protected store could not be read: the sign-in is kept, and authenticated requests are withheld until
 * it can be (adr-014 decision 1).
 */
export class CredentialUnavailable extends Data.TaggedError('CredentialUnavailable') {}

/**
 * A credential with the server session it belongs to. Whatever sends the credential sends it on that session, never
 * on the one current by then (adr-014 decision 7).
 */
export interface IssuedCredential {
  readonly secret: Redacted.Redacted<string>;
  readonly server: ServerSession;
}

/**
 * The bearer credential every signed-in request carries (adr-004 decision 5), none when signed out. The sign-in
 * feature supplies it from the phone's protected store.
 */
export class Credential extends Context.Service<
  Credential,
  {
    readonly current: Effect.Effect<Option.Option<IssuedCredential>, CredentialUnavailable>;
  }
>()('client/Credential') {}

/**
 * Where every request signals that its credential was refused, stamped with the credential it was sent under
 * (adr-004 decision 13). The sign-in feature decides what a signal does.
 */
export class RefusedCredential extends Context.Service<
  RefusedCredential,
  { readonly signal: (sentUnder: Option.Option<IssuedCredential>) => Effect.Effect<void> }
>()('client/RefusedCredential') {}
