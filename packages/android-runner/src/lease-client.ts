import { Clock, Data, Effect } from 'effect';
import type { Daemon, DaemonUnavailable } from './runner-client.ts';
import {
  type Acquire,
  type Booting,
  ConnectionClosed,
  type Holder,
  PROTOCOL_VERSION,
  type Queued,
} from './runner-protocol.ts';

/** How often one command goes back to a daemon that died while it was being asked. */
const RECONNECT_LIMIT = 5;

export class WaitLimitReached extends Data.TaggedError('WaitLimitReached')<{
  readonly waitedMs: number;
  readonly holders: readonly Holder[];
}> {}
export class WorktreeOccupied extends Data.TaggedError('WorktreeOccupied')<{
  readonly pid?: number;
}> {}
class LeaseLost extends Data.TaggedError('LeaseLost') {}
class DaemonKeepsDying extends Data.TaggedError('DaemonKeepsDying') {}

export type LeaseFailure =
  WaitLimitReached | WorktreeOccupied | LeaseLost | DaemonKeepsDying | DaemonUnavailable;

const isClosed = (error: unknown): error is ConnectionClosed => error instanceof ConnectionClosed;

type Wanted = Omit<Acquire, 'type' | 'protocol' | 'waitedMs'>;
type BootReport = Omit<Booting, 'type' | 'protocol'>;

/**
 * One start's side of its lease. Each step is asked until the daemon answers it. When the daemon dies in between,
 * the same request goes to the next one, which knows it by its request ID.
 */
export const makeLeaseClient = (
  first: Daemon,
  reconnect: Effect.Effect<Daemon, DaemonUnavailable>,
  onRetry: (reason: string) => Effect.Effect<void>,
) => {
  let daemon: Daemon | undefined = first;
  let reconnects = 0;
  /** The lease once it is granted, with all that the next daemon has to be told about it. */
  let held:
    | { readonly ask: Wanted; readonly leaseId: string; readonly booting?: BootReport }
    | undefined;

  const sendAcquire = ({ send }: Daemon, ask: Wanted, waitedMs: number) =>
    send({ type: 'acquire', protocol: PROTOCOL_VERSION, waitedMs, ...ask });
  const sendBooting = ({ send }: Daemon, report: BootReport) =>
    send({ type: 'booting', protocol: PROTOCOL_VERSION, ...report });

  /** The connection, opened again and told what the last daemon knew when that one is gone. */
  const connected = Effect.gen(function* () {
    if (daemon) return daemon;
    if (reconnects >= RECONNECT_LIMIT) return yield* new DaemonKeepsDying();
    reconnects += 1;
    yield* onRetry('daemon died during the request');
    const next = yield* reconnect;
    if (held) {
      // The wait is over: the request ID alone brings the lease back.
      yield* sendAcquire(next, held.ask, 0);
      const reply = yield* next.receive;
      if (reply.type !== 'granted' || reply.leaseId !== held.leaseId) {
        return yield* new LeaseLost();
      }
      if (held.booting) {
        yield* sendBooting(next, held.booting);
        yield* next.receive;
      }
    }
    daemon = next;
    return next;
  });

  /** Runs one exchange, and runs it again with the next daemon when the connection is lost. */
  const persist = <A, E>(exchange: (daemon: Daemon) => Effect.Effect<A, E | ConnectionClosed>) =>
    Effect.flatMap(connected, exchange).pipe(
      Effect.tapError((error) =>
        Effect.sync(() => {
          if (isClosed(error)) daemon = undefined;
        }),
      ),
      Effect.retry({ while: isClosed }),
      Effect.catchIf(isClosed, () => Effect.fail(new DaemonKeepsDying())),
    );

  return {
    /** Waits for a place, for at most `limitMs`. */
    acquire: (ask: Wanted, limitMs: number, onQueued: (news: Queued) => Effect.Effect<void>) =>
      Effect.gen(function* () {
        const since = yield* Clock.currentTimeMillis;
        let holders: readonly Holder[] = [];
        const lease = yield* persist((current) =>
          Effect.gen(function* () {
            // The wait so far goes along, so that a caller keeps its place behind a new daemon.
            yield* sendAcquire(current, ask, (yield* Clock.currentTimeMillis) - since);
            while (true) {
              const reply = yield* current.receive;
              if (reply.type === 'granted') return reply;
              if (reply.type === 'occupied') return yield* new WorktreeOccupied({ pid: reply.pid });
              if (reply.type !== 'queued') continue;
              holders = reply.holders;
              yield* onQueued(reply);
            }
          }),
        ).pipe(
          Effect.timeoutOrElse({
            duration: limitMs,
            orElse: () =>
              Effect.flatMap(Clock.currentTimeMillis, (now) =>
                Effect.fail(new WaitLimitReached({ waitedMs: now - since, holders })),
              ),
          }),
        );
        held = { ask, leaseId: lease.leaseId };
        return { slot: lease.slot, waitedMs: (yield* Clock.currentTimeMillis) - since };
      }),

    booting: (report: BootReport) =>
      persist((current) =>
        Effect.gen(function* () {
          yield* sendBooting(current, report);
          yield* current.receive;
          if (held) held = { ...held, booting: report };
        }),
      ),

    ready: persist((current) =>
      Effect.gen(function* () {
        yield* current.send({ type: 'ready', protocol: PROTOCOL_VERSION });
        yield* current.receive;
      }),
    ),

    /** The connection to report the end of the request on. */
    current: connected,
  };
};
