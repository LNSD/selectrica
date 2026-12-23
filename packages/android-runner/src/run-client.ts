import { Clock, Data, Effect } from 'effect';
import { AvdUnavailable } from './avd-copy.ts';
import { type DaemonKeepsDying, keepConnected } from './daemon-connection.ts';
import type { Daemon, DaemonUnavailable } from './runner-client.ts';
import { PROTOCOL_VERSION, type Turn, type Use, type Waiting } from './runner-protocol.ts';

export class NoTurn extends Data.TaggedError('NoTurn')<{
  readonly waitedMs: number;
  readonly behind: Waiting['behind'];
}> {}
export class TargetUnleased extends Data.TaggedError('TargetUnleased') {}

export type RunFailure = NoTurn | TargetUnleased | DaemonKeepsDying | DaemonUnavailable;

type Ask = Omit<Use, 'type' | 'protocol' | 'waitedMs' | 'sinceArrivalMs' | 'held'>;

/** One run's side of its turn on a target. */
export const makeRunClient = (
  first: Daemon,
  reconnect: Effect.Effect<Daemon, DaemonUnavailable>,
  onRetry: (reason: string) => Effect.Effect<void>,
) => {
  /** Set once the run has its turn: what the next daemon must hear. */
  let running: { readonly ask: Ask; evidence?: string } | undefined;

  const sendUse = (
    { send }: Daemon,
    ask: Ask,
    line: Pick<Use, 'waitedMs' | 'sinceArrivalMs' | 'held'>,
  ) => send({ type: 'use', protocol: PROTOCOL_VERSION, ...line, ...ask });
  const sendEvidence = ({ send }: Daemon, path: string) =>
    send({ type: 'evidence', protocol: PROTOCOL_VERSION, path });

  const { connected, persist } = keepConnected(first, reconnect, onRetry, (next) =>
    Effect.gen(function* () {
      if (!running) return;
      yield* sendUse(next, running.ask, { waitedMs: 0, sinceArrivalMs: 0, held: true });
      const reply = yield* next.receive;
      if (reply.type !== 'turn') return yield* new TargetUnleased();
      if (running.evidence) yield* sendEvidence(next, running.evidence);
    }),
  );

  return {
    /** Waits for the turn of a request made at `since`, for at most `limitMs` from now. */
    enter: (
      ask: Ask,
      since: number,
      limitMs: number,
      onWaiting: (news: Waiting) => Effect.Effect<void>,
    ) =>
      Effect.gen(function* () {
        const from = yield* Clock.currentTimeMillis;
        let behind: Waiting['behind'] = [];
        const turn: Turn = yield* persist((daemon) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const line = { waitedMs: now - from, sinceArrivalMs: now - since, held: false };
            yield* sendUse(daemon, ask, line);
            while (true) {
              const reply = yield* daemon.receive;
              if (reply.type === 'turn') return reply;
              if (reply.type === 'unleased') return yield* new TargetUnleased();
              if (reply.type !== 'waiting') continue;
              behind = reply.behind;
              yield* onWaiting(reply);
            }
          }),
        ).pipe(
          Effect.timeoutOrElse({
            duration: limitMs,
            orElse: () =>
              Effect.flatMap(Clock.currentTimeMillis, (now) =>
                Effect.fail(new NoTurn({ waitedMs: now - from, behind })),
              ),
          }),
        );
        running = { ask };
        return { leaseId: turn.leaseId, waitedMs: (yield* Clock.currentTimeMillis) - from };
      }),

    /**
     * Listens for the daemon ending this run, and goes to the next daemon at once when one dies: until then nobody
     * would notice that this run was killed.
     */
    watch: (onEnding: (reason: string) => Effect.Effect<void>) =>
      persist((daemon) =>
        Effect.gen(function* () {
          while (true) {
            const reply = yield* daemon.receive;
            if (reply.type === 'ending') yield* onEnding(reply.reason);
          }
        }),
      ),

    evidence: (path: string) =>
      Effect.gen(function* () {
        if (!running) return;
        running.evidence = path;
        yield* sendEvidence(yield* connected, path);
      }),

    /** Ends every run in this worktree. */
    endRuns: persist((daemon) =>
      Effect.gen(function* () {
        yield* daemon.send({ type: 'end-runs', protocol: PROTOCOL_VERSION });
        while ((yield* daemon.receive).type !== 'recorded');
      }),
    ),

    /** Has the AVD of this worktree's lease deleted, whose emulator is gone. */
    discardAvd: persist((daemon) =>
      Effect.gen(function* () {
        yield* daemon.send({ type: 'discard-avd', protocol: PROTOCOL_VERSION });
        while (true) {
          const reply = yield* daemon.receive;
          if (reply.type === 'recorded') return;
          if (reply.type === 'unleased') return yield* new TargetUnleased();
          if (reply.type === 'avd-refused') {
            return yield* new AvdUnavailable({ reason: reply.reason });
          }
        }
      }),
    ),

    /** The connection to report the end of the request on. */
    current: connected,
  };
};
export type RunClient = ReturnType<typeof makeRunClient>;
