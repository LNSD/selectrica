import { Context, Effect, Exit, Fiber, Layer, Scope, type Stream, SubscriptionRef } from 'effect';
import { type Activity, makeActivity } from './activity';

/** Multica Cloud, the server the app talks to until the user names another (FR-001). */
export const cloudUrl = 'https://api.multica.ai';

/**
 * The current server, the scope that owns the client's work against it (adr-004 decisions 1 and 6) and the record of
 * that work (decision 14). Each change of server opens another session, even for the same address, so compare the
 * session and never its `url`.
 */
export interface ServerSession {
  readonly url: string;
  readonly scope: Scope.Closeable;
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
    /**
     * Makes a session opened with `openSession` the current one, keeping its record, and closes the previous session's
     * scope.
     */
    readonly moveTo: (session: ServerSession) => Effect.Effect<void>;
  }
>()('client/Server') {}

/**
 * Runs work in a server session's scope, so a change of server interrupts all of it. On a session that has already
 * ended it starts nothing and is interrupted. Interrupting the caller, as leaving a screen does, interrupts the work
 * too (FR-008); joining alone would leave it running in the server's scope.
 */
export const runOn = <A, E, R>(session: ServerSession, work: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkIn(work, session.scope);
    return yield* Fiber.join(fiber).pipe(Effect.onInterrupt(() => Fiber.interrupt(fiber)));
  });

/**
 * Opens a session on a server without making it current, so a replacement can be signed in to while the current server
 * goes on. Whoever opens it closes its scope, unless `moveTo` takes it over.
 */
export const openSession = (url: string): Effect.Effect<ServerSession> =>
  Effect.all({ url: Effect.succeed(url), scope: Scope.make(), activity: makeActivity });

export const layer = (url: string = cloudUrl) =>
  Layer.effect(
    Server,
    Effect.gen(function* () {
      const ref = yield* SubscriptionRef.make(yield* openSession(url));
      yield* Effect.addFinalizer(() =>
        Effect.flatMap(SubscriptionRef.get(ref), (session) =>
          Scope.close(session.scope, Exit.void),
        ),
      );
      const moveTo = (session: ServerSession) =>
        Effect.flatMap(SubscriptionRef.getAndSet(ref, session), (previous) =>
          Scope.close(previous.scope, Exit.void),
        );
      return Server.of({
        current: SubscriptionRef.get(ref),
        sessions: SubscriptionRef.changes(ref),
        change: (next) => Effect.flatMap(openSession(next), moveTo),
        moveTo,
      });
    }),
  );
