import { Context, Effect, Exit, Layer, Scope, type Stream, SubscriptionRef } from 'effect';
import { type Activity, makeActivity } from './activity';

/** Multica Cloud, the server the app talks to until the user names another (FR-001). */
export const cloudUrl = 'https://api.multica.ai';

/**
 * The current server, the scope that owns the client's work against it (adr-004 decisions 1 and 6) and the record of
 * that work (decision 14).
 */
export interface ServerSession {
  readonly url: string;
  readonly scope: Scope.Scope;
  readonly activity: Activity;
}

export class Server extends Context.Service<
  Server,
  {
    readonly current: Effect.Effect<ServerSession>;
    /** The current session, then every session after a change of server. */
    readonly sessions: Stream.Stream<ServerSession>;
    /** Points the client at another server, with an empty record, and closes the previous session's scope (FR-071). */
    readonly change: (url: string) => Effect.Effect<void>;
  }
>()('client/Server') {}

const open = (url: string) =>
  Effect.all({ url: Effect.succeed(url), scope: Scope.make(), activity: makeActivity });

export const layer = (url: string = cloudUrl) =>
  Layer.effect(
    Server,
    Effect.gen(function* () {
      const ref = yield* SubscriptionRef.make(yield* open(url));
      yield* Effect.addFinalizer(() =>
        Effect.flatMap(SubscriptionRef.get(ref), (session) =>
          Scope.close(session.scope, Exit.void),
        ),
      );
      return Server.of({
        current: SubscriptionRef.get(ref),
        sessions: SubscriptionRef.changes(ref),
        change: (next) =>
          Effect.gen(function* () {
            const session = yield* open(next);
            const previous = yield* SubscriptionRef.getAndSet(ref, session);
            yield* Scope.close(previous.scope, Exit.void);
          }),
      });
    }),
  );
