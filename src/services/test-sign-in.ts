import { Context, Effect, Redacted } from 'effect';
import type { Account } from '../client/account';
import { Server } from '../client/server';
import type { SignInKind } from './environment/environments';
import { Session } from './session';

/** Signs in on the server active now, as a screen does once that server accepted the secret. */
export const signInHere = (
  services: Context.Context<Session | Server>,
  secret: string,
  kind: SignInKind,
  account: Account,
) =>
  Effect.flatMap(Context.get(services, Server).current, (server) =>
    Context.get(services, Session).complete(Redacted.make(secret), kind, account, server),
  );
