import { Data, Effect } from 'effect';
import type { Daemon, DaemonUnavailable } from './runner-client.ts';
import { ConnectionClosed } from './runner-protocol.ts';

/** How often one command goes back to a daemon that died while it was being asked. */
const RECONNECT_LIMIT = 5;

export class DaemonKeepsDying extends Data.TaggedError('DaemonKeepsDying') {}

const isClosed = (error: unknown): error is ConnectionClosed => error instanceof ConnectionClosed;

/**
 * One request's connection, which outlives the daemon behind it. When a daemon dies, `resume` tells the next one what
 * the last one knew, before anything else is asked of it.
 */
export const keepConnected = <E>(
  first: Daemon,
  reconnect: Effect.Effect<Daemon, DaemonUnavailable>,
  onRetry: (reason: string) => Effect.Effect<void>,
  resume: (next: Daemon) => Effect.Effect<void, E>,
) => {
  let daemon: Daemon | undefined = first;
  let reconnects = 0;

  const connected = Effect.gen(function* () {
    if (daemon) return daemon;
    if (reconnects >= RECONNECT_LIMIT) return yield* new DaemonKeepsDying();
    reconnects += 1;
    yield* onRetry('daemon died during the request');
    const next = yield* reconnect;
    yield* resume(next);
    daemon = next;
    return next;
  });

  /** Runs one exchange, and runs it again with the next daemon when the connection is lost. */
  const persist = <A, F>(exchange: (daemon: Daemon) => Effect.Effect<A, F>) =>
    Effect.flatMap(connected, exchange).pipe(
      Effect.tapError((error) =>
        Effect.sync(() => {
          if (isClosed(error)) daemon = undefined;
        }),
      ),
      Effect.retry({ while: isClosed }),
      Effect.catchIf(isClosed, () => Effect.fail(new DaemonKeepsDying())),
    );

  return { connected, persist };
};
