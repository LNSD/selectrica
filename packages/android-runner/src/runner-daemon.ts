// The daemon's entry point. Only runner-client starts it, under flock: holding the lock is what makes it the
// one daemon of this user, and what lets it treat a socket file it finds as left behind.
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { hostname } from 'node:os';
import { Cause, Data, Effect, Exit, FiberSet, Metric, Option, Queue, Tracer } from 'effect';
import { PHASES } from './android-phases.ts';
import { concerns } from './event-log.ts';
import { makeScheduler, type Scheduler } from './lease-scheduler.ts';
import { makeReaders } from './reader-connection.ts';
import { DAEMON_STARTED, DAEMON_STOPPED, eventLog } from './runner-log.ts';
import {
  type Capacity,
  type Command,
  type Correlation,
  decodeLine,
  Envelope,
  type Finish,
  Following,
  type MetricValue,
  Opening,
  openLines,
  PROTOCOL_VERSION,
  RETRIED,
  type Subject,
} from './runner-protocol.ts';
import { loadSettings } from './runner-settings.ts';
import { ensureStateDir, paths } from './runner-state.ts';

const IDLE_LIMIT = '10 minutes';

class ListenFailed extends Data.TaggedError('ListenFailed')<{ readonly cause: unknown }> {}

const requests = Metric.counter('android_requests_total', { incremental: true });
const active = Metric.gauge('android_requests_active');
const phases = Metric.histogram('android_phase_seconds', {
  boundaries: [1, 5, 15, 30, 60, 120, 300, 600],
});
const refused = Metric.counter('android_connections_refused_total', { incremental: true });

const retries = Metric.counter('android_retries_total', { incremental: true });

const metricValues = Effect.map(Metric.snapshot, (snapshots) =>
  snapshots.flatMap((metric): MetricValue[] => {
    const { id: name, attributes: labels = {} } = metric;
    switch (metric.type) {
      case 'Counter':
        return [{ name, labels, values: { count: Number(metric.state.count) } }];
      case 'Gauge':
        return [{ name, labels, values: { value: Number(metric.state.value) } }];
      case 'Histogram': {
        const { count, min, max, sum } = metric.state;
        return [{ name, labels, values: { count, min, max, sum } }];
      }
      default:
        return [];
    }
  }),
);

interface Active extends Correlation {
  readonly command: Command;
  readonly startedAt: string;
}

const [worktree = 'unknown', revision = 'unknown'] = process.argv.slice(2);
const daemonId = randomUUID();
const startedAt = new Date().toISOString();

type Lines = Effect.Success<ReturnType<typeof openLines>>;

const capacityOf = (scheduler: Scheduler): Capacity => {
  const { emulatorLimit, queue, leases, unmanaged } = scheduler.state();
  return {
    emulatorLimit,
    emulatorsInUse: leases.length + unmanaged.length,
    queueDepth: queue.length,
    leases,
  };
};

const makeHandler = (
  running: Map<string, Active>,
  settled: Queue.Queue<void>,
  scheduler: Scheduler,
) => {
  /** Follows a request until it says how it ended. A message that makes no sense ends it as lost. */
  const follow = (lines: Lines, opening: Active) =>
    Effect.gen(function* () {
      const confirm = (done: boolean) =>
        lines.send({ type: done ? 'recorded' : 'rejected', protocol: PROTOCOL_VERSION });
      while (true) {
        const message = yield* Effect.flatMap(lines.next, (line) => decodeLine(Following, line));
        switch (message.type) {
          case 'acquire': {
            const known = yield* scheduler.acquire(opening, message, lines.send);
            if (known) break;
            yield* Effect.logWarning('request refused: its processes were not found');
            yield* lines.send({ type: 'rejected', protocol: PROTOCOL_VERSION });
            break;
          }
          case 'booting':
            yield* confirm(yield* scheduler.booting(opening, message));
            break;
          case 'prepare-avd':
            if (!(yield* scheduler.prepareAvd(opening, message, lines.send))) yield* confirm(false);
            break;
          case 'baseline-built': {
            const { drawnWith } = message;
            const known = yield* scheduler.baselineBuilt(opening, drawnWith, lines.send);
            if (!known) yield* confirm(false);
            break;
          }
          case 'baseline-failed':
            yield* confirm(yield* scheduler.baselineFailed(opening, message.reason));
            break;
          case 'discard-avd':
            yield* scheduler.discardAvd(opening).pipe(
              Effect.flatMap((leased) =>
                leased
                  ? confirm(true)
                  : lines.send({ type: 'unleased', protocol: PROTOCOL_VERSION }),
              ),
              Effect.catchTag('AvdUnavailable', ({ reason }) =>
                lines.send({ type: 'avd-refused', protocol: PROTOCOL_VERSION, reason }),
              ),
            );
            break;
          case 'ready': {
            // A loop asks for a turn with each journey, at its own time. Any other run boots an emulator to use it now.
            const run = [...running.values()].find(
              ({ runId, command }) =>
                runId === opening.runId && command !== 'start' && command !== 'loop',
            );
            if (run) yield* scheduler.runs.expect(run);
            const known = yield* scheduler.ready(opening, message);
            if (!known) yield* confirm(false);
            else yield* lines.send({ type: 'recorded', protocol: PROTOCOL_VERSION, ...known });
            break;
          }
          case 'use': {
            const known = yield* scheduler.runs.ask(opening, message, lines.send);
            if (known) break;
            yield* Effect.logWarning('run refused: its processes were not found');
            yield* lines.send({ type: 'rejected', protocol: PROTOCOL_VERSION });
            break;
          }
          case 'evidence':
            yield* scheduler.evidence(opening, message.path);
            break;
          case 'end-runs': {
            const gone = yield* scheduler.runs.endIn(opening.worktree);
            const type = gone ? 'recorded' : 'rejected';
            yield* lines.send({ type, protocol: PROTOCOL_VERSION });
            break;
          }
          case 'finish':
            return Option.some(message);
        }
      }
    }).pipe(Effect.catchTag('ConnectionClosed', () => Effect.succeed(Option.none<Finish>())));

  const settle = (opening: Active, { exitCode, phases: spent, released }: Finish) => {
    if (opening.command === 'start') return scheduler.startEnded(opening, exitCode, spent.boot);
    if (released) return scheduler.stopEnded(opening.worktree);
    return scheduler.runs.finished(opening, exitCode);
  };

  const serve = (lines: Lines, opening: Active) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.gen(function* () {
          running.set(opening.requestId, opening);
          yield* Metric.update(active, running.size);
        }),
        () =>
          Effect.gen(function* () {
            running.delete(opening.requestId);
            yield* Metric.update(active, running.size);
            yield* Queue.offer(settled, undefined);
          }),
      );
      if (opening.command === 'start') {
        yield* Effect.addFinalizer(() => scheduler.disconnected(opening));
      } else yield* Effect.addFinalizer(() => scheduler.runs.disconnected(opening));
      if (opening.command === 'stop') yield* scheduler.stopRunning(opening.worktree);
      yield* Effect.logInfo('request accepted');
      yield* lines.send({
        type: 'welcome',
        protocol: PROTOCOL_VERSION,
        daemonId,
        daemonPid: process.pid,
      });
      const finish = yield* follow(lines, opening);
      const outcome = Option.match(finish, {
        onNone: () => 'lost',
        onSome: ({ exitCode }) => (exitCode === 0 ? 'passed' : 'failed'),
      });
      yield* Metric.update(
        Metric.withAttributes(requests, { command: opening.command, outcome }),
        1,
      );
      yield* Effect.annotateCurrentSpan('outcome', outcome);
      if (Option.isNone(finish)) {
        yield* Effect.logWarning('client lost before its request ended');
        return;
      }
      yield* settle(opening, finish.value);
      const { exitCode, phases: spent, retries: repeated, target } = finish.value;
      for (const step of RETRIED) {
        if (repeated[step] === 0) continue;
        yield* Metric.update(Metric.withAttributes(retries, { step }), repeated[step]);
      }
      for (const phase of PHASES) {
        if (spent[phase] === 0) continue;
        yield* Metric.update(Metric.withAttributes(phases, { phase }), spent[phase] / 1000);
      }
      yield* Effect.logInfo('request ended').pipe(
        Effect.annotateLogs({
          outcome,
          exitCode,
          ...Object.fromEntries(PHASES.map((phase) => [`${phase}Ms`, spent[phase]])),
          retries: RETRIED.reduce((total, step) => total + repeated[step], 0),
          ...(target ? { target } : {}),
        }),
      );
      yield* lines.send({ type: 'recorded', protocol: PROTOCOL_VERSION });
    }).pipe(Effect.scoped);

  // A lease outlives the start that asked for it, and its end is the last thing that request and run have to log.
  const isLive = (subject?: Subject) =>
    !subject ||
    [...running.values(), ...scheduler.leases()].some((named) => concerns(named, subject));
  const emulatorOf = (subject: Subject, inWorktree: string) => {
    const leases = scheduler.leases();
    const own = leases.find((lease) => concerns(lease, subject));
    if (own) return own.target;
    // A start without a lease has yet to get its emulator. The one that is still there belongs to an earlier start.
    const starting = [...running.values()].some(
      (request) => request.command === 'start' && concerns(request, subject),
    );
    if (starting) return undefined;
    return leases.find((lease) => lease.worktree === inWorktree && !lease.releasing)?.target;
  };
  const read = makeReaders(
    {
      isLive,
      emulatorOf,
      metrics: Effect.map(metricValues, (metrics) =>
        Option.some({
          log: 'metrics',
          at: new Date().toISOString(),
          capacity: capacityOf(scheduler),
          metrics,
        }),
      ),
    },
    daemonId,
  );

  const answer = (socket: Socket, lines: Lines) =>
    Effect.gen(function* () {
      const line = yield* lines.next;
      const envelope = yield* decodeLine(Envelope, line);
      if (envelope.protocol !== PROTOCOL_VERSION) {
        yield* Metric.update(Metric.withAttributes(refused, { reason: 'incompatible' }), 1);
        yield* Effect.logWarning('incompatible client refused').pipe(
          Effect.annotateLogs({ protocol: PROTOCOL_VERSION, clientProtocol: envelope.protocol }),
        );
        yield* lines.send({ type: 'incompatible', protocol: PROTOCOL_VERSION });
        return;
      }
      const opening = yield* decodeLine(Opening, line);
      if (opening.type === 'status') {
        yield* lines.send({
          type: 'state',
          protocol: PROTOCOL_VERSION,
          daemonId,
          daemonPid: process.pid,
          worktree,
          revision,
          startedAt,
          active: [...running.values()],
          ...scheduler.state(),
          metrics: yield* metricValues,
        });
        return;
      }
      if (opening.type === 'read') return yield* read(socket, lines, opening.query);
      const { type: _type, protocol: _protocol, trace, span, ...request } = opening;
      const fields = { ...request, daemonId };
      yield* serve(lines, { ...request, startedAt: new Date().toISOString() }).pipe(
        Effect.withSpan('request', {
          attributes: fields,
          parent: Tracer.externalSpan({ traceId: trace, spanId: span }),
        }),
        Effect.annotateLogs(fields),
      );
    });

  return (socket: Socket) =>
    Effect.gen(function* () {
      yield* Effect.addFinalizer(() => Effect.sync(() => socket.destroySoon()));
      const lines = yield* openLines(socket);
      yield* answer(socket, lines).pipe(
        Effect.catchTag('InvalidMessage', () =>
          Effect.gen(function* () {
            yield* Metric.update(Metric.withAttributes(refused, { reason: 'invalid' }), 1);
            yield* Effect.logWarning('invalid message refused');
            yield* lines.send({ type: 'rejected', protocol: PROTOCOL_VERSION });
          }),
        ),
        Effect.catchTag('ConnectionClosed', () => Effect.void),
      );
    }).pipe(Effect.scoped);
};

const listen = Effect.acquireRelease(
  Effect.callback<Server, ListenFailed>((resume) => {
    const server = createServer();
    server.once('error', (cause) => resume(Effect.fail(new ListenFailed({ cause }))));
    server.listen(paths.socket, () => resume(Effect.succeed(server)));
  }),
  // Closing also removes the socket file.
  (server) => Effect.sync(() => server.close()),
);

const stopSignal = Effect.callback<string>((resume) => {
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.once(signal, () => resume(Effect.succeed(`signal ${signal}`)));
  }
});

const main = Effect.gen(function* () {
  ensureStateDir();
  const settings = yield* loadSettings;
  const afterCrash = existsSync(paths.socket);
  if (afterCrash) {
    rmSync(paths.socket);
    yield* Effect.logWarning('stale socket replaced: the previous daemon did not shut down');
  }
  const running = new Map<string, Active>();
  const settled = yield* Queue.sliding<void>(1);
  const { reason, capacity } = yield* Effect.gen(function* () {
    // Before the socket: whoever connects must find the leases of the daemon before this one.
    const scheduler = yield* makeScheduler(settings, {
      afterCrash,
      onLeaseEnded: Queue.offer(settled, undefined),
    });
    const server = yield* listen;
    const run = yield* FiberSet.makeRuntime();
    const handle = makeHandler(running, settled, scheduler);
    server.on('connection', (socket) => run(handle(socket)));
    yield* Effect.logInfo(DAEMON_STARTED).pipe(Effect.annotateLogs({ ...settings }));

    // Only a request or a lease that ends restarts the idle time. Refused clients, readers and diagnostics do not, so an
    // outdated daemon cannot be kept alive by the clients it turns away.
    const idle = Effect.gen(function* () {
      while (true) {
        const ended = yield* Queue.take(settled).pipe(Effect.timeoutOption(IDLE_LIMIT));
        if (Option.isNone(ended) && running.size === 0 && !scheduler.busy())
          return `idle for ${IDLE_LIMIT}`;
      }
    });
    const reason = yield* Effect.raceFirst(idle, stopSignal);
    return { reason, capacity: capacityOf(scheduler) };
  }).pipe(
    Effect.scoped,
    Effect.onError(() =>
      Effect.logError(DAEMON_STOPPED).pipe(Effect.annotateLogs({ reason: 'failure' })),
    ),
  );
  yield* Effect.logInfo(DAEMON_STOPPED).pipe(
    // What a reader without a daemon gets as the current figures.
    Effect.annotateLogs({
      reason,
      capacity: JSON.stringify(capacity),
      metrics: JSON.stringify(yield* metricValues),
    }),
  );
});

// Files and the socket are created for this user alone.
process.umask(0o077);
const exit = await Effect.runPromiseExit(
  main.pipe(
    Effect.annotateLogs({
      host: hostname(),
      worktree,
      revision,
      daemonId,
      protocol: PROTOCOL_VERSION,
    }),
    Effect.provide(eventLog('daemon')),
  ),
);
if (Exit.isFailure(exit)) console.error(Cause.pretty(exit.cause));
process.exit(Exit.isSuccess(exit) ? 0 : 1);
