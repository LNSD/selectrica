import { type ChildProcess, spawn } from 'node:child_process';
import { closeSync, openSync, statSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Data, Effect, Schedule } from 'effect';
import {
  type Command,
  type ConnectionClosed,
  type Correlation,
  type DaemonState,
  decodeLine,
  type Finish,
  type Following,
  type InvalidMessage,
  openLines,
  PROTOCOL_VERSION,
  Reply,
} from './runner-protocol.ts';
import { ensureStateDir, paths } from './runner-state.ts';

const MAX_CRASH_BYTES = 64 * 1024;
/** What flock exits with when another daemon holds the lock. */
const LOCK_HELD = 75;
/** Stands for a daemon that a signal ended, which has no exit code. */
const KILLED = -1;

export class NotListening extends Data.TaggedError('NotListening')<{ readonly code?: string }> {}
class StateUnavailable extends Data.TaggedError('StateUnavailable')<{ readonly cause: unknown }> {}
class DaemonDidNotStart extends Data.TaggedError('DaemonDidNotStart')<{
  readonly exitCode: number;
}> {}
export class DaemonTimedOut extends Data.TaggedError('DaemonTimedOut') {}
export class DaemonRefused extends Data.TaggedError('DaemonRefused') {}
class IncompatibleDaemon extends Data.TaggedError('IncompatibleDaemon')<{
  readonly protocol: number;
}> {}

export type DaemonUnavailable =
  | StateUnavailable
  | DaemonDidNotStart
  | DaemonTimedOut
  | DaemonRefused
  | IncompatibleDaemon
  | InvalidMessage;

export function explain(failure: DaemonUnavailable): string {
  switch (failure._tag) {
    case 'IncompatibleDaemon':
      return `the running daemon speaks protocol ${failure.protocol} and this worktree speaks ${PROTOCOL_VERSION}`;
    case 'DaemonDidNotStart':
      return `the daemon did not start (exit ${failure.exitCode}); see ${paths.crashes}`;
    case 'DaemonTimedOut':
      return 'the daemon did not answer in time';
    case 'DaemonRefused':
      return 'the daemon refused the request';
    case 'InvalidMessage':
      return 'the daemon sent an unreadable answer';
    case 'StateUnavailable':
      return `cannot use ${paths.stateDir}`;
  }
}

export const connect = Effect.acquireRelease(
  Effect.callback<Socket, NotListening>((resume) => {
    const socket = createConnection(paths.socket);
    socket.once('connect', () => resume(Effect.succeed(socket)));
    socket.once('error', (error: NodeJS.ErrnoException) =>
      resume(Effect.fail(new NotListening({ code: error.code }))),
    );
    return Effect.sync(() => socket.destroy());
  }),
  (socket) => Effect.sync(() => socket.destroy()),
);

// The daemon leads a session of its own, in /, with no environment beyond PATH, so it holds nothing
// of the worktree that started it. flock becomes the daemon, which keeps the lock until it exits.
function spawnDaemon(origin: Correlation): ChildProcess {
  const size = statSync(paths.crashes, { throwIfNoEntry: false })?.size ?? 0;
  const crashes = openSync(paths.crashes, size > MAX_CRASH_BYTES ? 'w' : 'a', 0o600);
  try {
    const daemon = fileURLToPath(new URL('./runner-daemon.ts', import.meta.url));
    const run = [process.execPath, daemon, origin.worktree, origin.revision];
    const child = spawn(
      'flock',
      ['--nonblock', '--conflict-exit-code', String(LOCK_HELD), '--no-fork', paths.lock, ...run],
      {
        cwd: '/',
        detached: true,
        env: { NODE_ENV: 'production', PATH: process.env.PATH },
        stdio: ['ignore', 'ignore', crashes],
      },
    );
    child.unref();
    return child;
  } finally {
    closeSync(crashes);
  }
}

// Starts a daemon until one listens. Losing the race for the lock is how first calls converge.
const makeStarter = (origin: Correlation) => {
  let child: { exitCode: number | undefined } | undefined;
  return Effect.gen(function* () {
    if (child && child.exitCode === undefined) return;
    // A daemon that failed on its own would fail again.
    if (
      child?.exitCode !== undefined &&
      child.exitCode !== LOCK_HELD &&
      child.exitCode !== KILLED
    ) {
      return yield* new DaemonDidNotStart({ exitCode: child.exitCode });
    }
    yield* Effect.try({
      try: () => {
        ensureStateDir();
        const started: { exitCode: number | undefined } = { exitCode: undefined };
        child = started;
        const daemon = spawnDaemon(origin);
        daemon.once('exit', (code) => {
          started.exitCode = code ?? KILLED;
        });
        daemon.once('error', () => {
          started.exitCode = 127;
        });
      },
      catch: (cause) => new StateUnavailable({ cause }),
    });
  });
};

type Lines = Effect.Success<ReturnType<typeof openLines>>;

/** Decodes one answer of the daemon. An answer that turns the client away is a failure. */
export const decodeReply = (line: string) =>
  Effect.gen(function* () {
    const reply = yield* decodeLine(Reply, line);
    if (reply.type === 'incompatible') {
      return yield* new IncompatibleDaemon({ protocol: reply.protocol });
    }
    if (reply.type === 'rejected') return yield* new DaemonRefused();
    return reply;
  });

const receive = (lines: Lines) => Effect.flatMap(lines.next, decodeReply);

export interface Daemon {
  readonly daemonId: string;
  readonly daemonPid: number;
  readonly send: (message: typeof Following.Type) => Effect.Effect<void>;
  readonly receive: ReturnType<typeof receive>;
}

/**
 * Opens the request on the shared daemon, starting it when none listens. The scope is the connection.
 * `onRetry` hears of a daemon that should have answered and did not. Waiting for one to come up is no retry.
 */
export const attach = (
  correlation: Correlation,
  command: Command,
  span: { traceId: string; spanId: string },
  onRetry: (reason: string) => Effect.Effect<void>,
) => {
  const start = makeStarter(correlation);
  let refused = false;
  return Effect.gen(function* () {
    const lines = yield* connect.pipe(
      Effect.tapError(({ code }) =>
        Effect.gen(function* () {
          yield* start;
          if (code !== 'ECONNREFUSED' || refused) return;
          refused = true;
          yield* onRetry('socket left by a daemon that is gone');
        }),
      ),
      Effect.flatMap(openLines),
    );
    yield* lines.send({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      command,
      ...correlation,
      trace: span.traceId,
      span: span.spanId,
    });
    const reply = yield* receive(lines).pipe(
      Effect.tapError((error) =>
        error._tag === 'ConnectionClosed'
          ? onRetry('daemon stopped before it answered')
          : Effect.void,
      ),
    );
    if (reply.type !== 'welcome') return yield* new DaemonRefused();
    const { daemonId, daemonPid } = reply;
    return { daemonId, daemonPid, send: lines.send, receive: receive(lines) } satisfies Daemon;
  }).pipe(
    // A daemon that is stopping closes the connection before it answers. The next one will serve it.
    Effect.retry({
      schedule: Schedule.exponential('50 millis', 1.5),
      while: (error) => error._tag === 'NotListening' || error._tag === 'ConnectionClosed',
    }),
    Effect.timeoutOrElse({
      duration: '5 seconds',
      orElse: () => Effect.fail(new DaemonTimedOut()),
    }),
    Effect.catchTag(['NotListening', 'ConnectionClosed'], () => Effect.fail(new DaemonTimedOut())),
  );
};

export type FinishReport = Omit<Finish, 'type' | 'protocol'>;

/** Reports how the request ended and waits until the daemon has it. */
export const finish = ({ send, receive }: Daemon, report: FinishReport) =>
  Effect.gen(function* () {
    yield* send({ type: 'finish', protocol: PROTOCOL_VERSION, ...report });
    // News of the queue may still be on its way to a caller that gave up.
    while ((yield* receive).type !== 'recorded');
  }).pipe(
    Effect.timeoutOrElse({
      duration: '1 second',
      orElse: () => Effect.fail(new DaemonTimedOut()),
    }),
  );

/** Asks a running daemon for its state. It never starts one: NotListening means that none runs. */
export const queryState: Effect.Effect<
  DaemonState,
  NotListening | ConnectionClosed | DaemonUnavailable
> = Effect.gen(function* () {
  const lines = yield* Effect.flatMap(connect, openLines);
  yield* lines.send({ type: 'status', protocol: PROTOCOL_VERSION });
  const reply = yield* receive(lines);
  if (reply.type !== 'state') return yield* new DaemonRefused();
  return reply;
}).pipe(
  Effect.scoped,
  Effect.timeoutOrElse({ duration: '2 seconds', orElse: () => Effect.fail(new DaemonTimedOut()) }),
);
