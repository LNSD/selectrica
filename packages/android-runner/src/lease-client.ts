import { Clock, Data, Effect } from 'effect';
import { type DaemonKeepsDying, keepConnected } from './daemon-connection.ts';
import type { Daemon, DaemonUnavailable } from './runner-client.ts';
import {
  type Acquire,
  type Booting,
  type Holder,
  PROTOCOL_VERSION,
  type PrepareAvd,
  type Queued,
  type Ready,
} from './runner-protocol.ts';

export class WaitLimitReached extends Data.TaggedError('WaitLimitReached')<{
  readonly waitedMs: number;
  readonly holders: readonly Holder[];
}> {}
export class WorktreeOccupied extends Data.TaggedError('WorktreeOccupied')<{
  readonly pid?: number;
}> {}
class LeaseLost extends Data.TaggedError('LeaseLost') {}
export class AvdRefused extends Data.TaggedError('AvdRefused')<{ readonly reason: string }> {}

export type LeaseFailure =
  WaitLimitReached | WorktreeOccupied | LeaseLost | DaemonKeepsDying | DaemonUnavailable;

type Wanted = Omit<Acquire, 'type' | 'protocol' | 'waitedMs'>;
type BootReport = Omit<Booting, 'type' | 'protocol'>;
type AvdWanted = Omit<PrepareAvd, 'type' | 'protocol'>;
type ReadyReport = Omit<Ready, 'type' | 'protocol'>;

/**
 * One start's side of its lease. Each step is asked until the daemon answers it. When the daemon dies in between,
 * the same request goes to the next one, which knows it by its request ID.
 */
export const makeLeaseClient = (
  first: Daemon,
  reconnect: Effect.Effect<Daemon, DaemonUnavailable>,
  onRetry: (reason: string) => Effect.Effect<void>,
) => {
  /** The lease once it is granted, with all that the next daemon has to be told about it. */
  let held:
    | { readonly ask: Wanted; readonly leaseId: string; readonly booting?: BootReport }
    | undefined;

  const sendAcquire = ({ send }: Daemon, ask: Wanted, waitedMs: number) =>
    send({ type: 'acquire', protocol: PROTOCOL_VERSION, waitedMs, ...ask });
  const sendBooting = ({ send }: Daemon, report: BootReport) =>
    send({ type: 'booting', protocol: PROTOCOL_VERSION, ...report });

  /** Waits until the daemon has recorded something. Returns what it adds for the user. */
  const recorded = ({ receive }: Daemon) =>
    Effect.gen(function* () {
      while (true) {
        const reply = yield* receive;
        if (reply.type === 'recorded') return reply.note;
        if (reply.type === 'avd-refused') return yield* new AvdRefused({ reason: reply.reason });
      }
    });

  const { connected, persist } = keepConnected(first, reconnect, onRetry, (next) =>
    Effect.gen(function* () {
      if (!held) return;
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
    }),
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

    /** Has the daemon place the AVD for the next boot. */
    prepareAvd: (wanted: AvdWanted, onWaiting: Effect.Effect<void>) =>
      Effect.gen(function* () {
        const since = yield* Clock.currentTimeMillis;
        return yield* persist((current) =>
          Effect.gen(function* () {
            const waited = (yield* Clock.currentTimeMillis) - since;
            yield* current.send({
              type: 'prepare-avd',
              protocol: PROTOCOL_VERSION,
              ...wanted,
              waitMs: Math.max(0, wanted.waitMs - waited),
            });
            while (true) {
              const reply = yield* current.receive;
              if (reply.type === 'avd') return reply;
              if (reply.type === 'avd-waiting') yield* onWaiting;
              if (reply.type === 'avd-refused') {
                return yield* new AvdRefused({ reason: reply.reason });
              }
            }
          }),
        );
      }),

    baselineBuilt: (drawnWith: string) =>
      persist((current) =>
        Effect.andThen(
          current.send({ type: 'baseline-built', protocol: PROTOCOL_VERSION, drawnWith }),
          recorded(current),
        ),
      ),

    baselineFailed: (reason: string) =>
      persist((current) =>
        Effect.andThen(
          current.send({ type: 'baseline-failed', protocol: PROTOCOL_VERSION, reason }),
          recorded(current),
        ),
      ),

    /** The emulator has booted. Returns what the user should know about it. */
    ready: (report: ReadyReport) =>
      persist((current) =>
        Effect.andThen(
          current.send({ type: 'ready', protocol: PROTOCOL_VERSION, ...report }),
          recorded(current),
        ),
      ),

    /** The connection to report the end of the request on. */
    current: connected,
  };
};
