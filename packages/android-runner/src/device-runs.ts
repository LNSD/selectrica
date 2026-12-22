// Who uses a target now, and who waits to. Runs share the host with each other. A timing has it alone: no other run
// and no boot. Both take their turn in the order they came, so neither can hold the other back forever.
//
// A run is a process group. Its lease does not end, and its emulator's port goes to nobody else, while anything in
// that group is alive.
import { normalize } from 'node:path';
import { Effect, Metric, Schema } from 'effect';
import { RUN_GRACE_MS } from './android-process.ts';
import {
  groupIsRunning,
  groupOf,
  identify,
  isRunning,
  ProcessId,
  pressureFields,
  signalRunningGroup,
} from './host-processes.ts';
import { logNotSaved, makeRecordStore } from './record-store.ts';
import {
  Command,
  Correlation,
  type Ending,
  PROTOCOL_VERSION,
  type RunState,
  type Turn,
  type Unleased,
  type Use,
  Uuid,
  type Waiting as WaitingNews,
} from './runner-protocol.ts';
import { paths } from './runner-state.ts';

/** How long one timing may keep the host to itself. */
const RESERVATION_LIMIT_MS = 10 * 60_000;
/** How long `endIn` waits for the runs it ends. */
const END_LIMIT_MS = RUN_GRACE_MS + 10_000;

const runsActive = Metric.gauge('android_runs_active');
const turnWait = Metric.histogram('android_run_wait_seconds', {
  boundaries: [1, 5, 15, 60, 300, 900, 1800],
});
const runLength = Metric.histogram('android_run_seconds', {
  boundaries: [15, 30, 60, 120, 300, 600, 1200],
});

const RunRecord = Schema.Struct({
  ...Correlation.fields,
  command: Command,
  client: ProcessId,
  group: ProcessId,
  serial: Schema.String,
  exclusive: Schema.Boolean,
  leaseId: Schema.optionalKey(Uuid),
  startedAt: Schema.Int,
  waitedMs: Schema.Int,
  evidence: Schema.optionalKey(Schema.String),
});
type RunRecord = typeof RunRecord.Type;
const store = makeRecordStore(paths.runs, RunRecord);

type Request = Correlation & { readonly command: Command };
type Tell = (message: WaitingNews | Turn | Unleased | Ending) => Effect.Effect<void>;

interface WaitingRun {
  readonly request: Request;
  /** What its place in line goes by. */
  readonly arrivedAt: number;
  readonly queuedAt: number;
  readonly client: ProcessId;
  readonly group: ProcessId;
  readonly serial: string;
  readonly exclusive: boolean;
  readonly tell: Tell;
  lastTold?: string;
}

type EndReason = 'client lost' | 'lease ended' | 'reservation over' | 'target stopping';

interface ActiveRun {
  record: RunRecord;
  /** Missing after a crash of the daemon, until the client is back. */
  tell?: Tell;
  ending?: { readonly reason: EndReason; readonly since: number; killed: boolean };
}

/** What the runs need to know of the leases. */
interface Host {
  /** False just after a crash, while the callers of the last daemon come back. */
  readonly serving: boolean;
  /** The worktrees whose emulator boots now. */
  readonly booting: readonly string[];
  /** The lease that holds this target, while its emulator runs. */
  readonly leaseOf: (worktree: string, serial: string) => string | undefined;
}

const requestOf = ({ runId, requestId, host, worktree, revision, command }: Request): Request => ({
  runId,
  requestId,
  host,
  worktree,
  revision,
  command,
});

const isEmulator = (serial: string) => serial.startsWith('emulator-');

const fieldsOf = ({ record }: ActiveRun) => ({
  ...requestOf(record),
  target: record.serial,
  ...(record.leaseId ? { leaseId: record.leaseId } : {}),
  // A reservation is the exclusive turn of one request, so that request's ID names it.
  ...(record.exclusive ? { reservationId: record.requestId } : {}),
});

const turnOf = ({ record: { leaseId } }: ActiveRun): Turn => ({
  type: 'turn',
  protocol: PROTOCOL_VERSION,
  ...(leaseId ? { leaseId } : {}),
});
const UNLEASED: Unleased = { type: 'unleased', protocol: PROTOCOL_VERSION };

export const makeDeviceRuns = (poke: Effect.Effect<unknown>) => {
  const waiting: WaitingRun[] = [];
  const active = new Map<string, ActiveRun>();
  /** The worktrees of runs whose own emulator is ready and that have yet to ask for their turn, by request ID. */
  const expected = new Map<string, string>();

  const reservation = () => [...active.values()].find(({ record }) => record.exclusive)?.record;

  const save = (run: ActiveRun, record: RunRecord) =>
    Effect.gen(function* () {
      yield* store.save(record.requestId, record);
      run.record = record;
    });

  const leave = (requestId: string) => {
    const index = waiting.findIndex(({ request }) => request.requestId === requestId);
    if (index >= 0) waiting.splice(index, 1);
    return index >= 0;
  };

  const ended = (run: ActiveRun, exitCode?: number) =>
    Effect.gen(function* () {
      const { record, ending } = run;
      if (!active.delete(record.requestId)) return;
      store.forget(record.requestId);
      const runMs = Date.now() - record.startedAt;
      const { command, exclusive } = record;
      const labels = { command, exclusive: String(exclusive) };
      yield* Metric.update(Metric.withAttributes(runLength, labels), runMs / 1000);
      yield* Effect.logInfo('run ended').pipe(
        Effect.annotateLogs({
          ...fieldsOf(run),
          reason: ending?.reason ?? 'finished',
          ...(exitCode === undefined ? {} : { exitCode }),
          waitedMs: record.waitedMs,
          runMs,
          ...(record.evidence ? { evidence: record.evidence } : {}),
          ...(exclusive ? pressureFields() : {}),
        }),
      );
      yield* poke;
    });

  const stop = (run: ActiveRun, reason: EndReason) =>
    Effect.gen(function* () {
      const { group } = run.record;
      if (!run.ending) {
        run.ending = { reason, since: Date.now(), killed: false };
        yield* Effect.logWarning('run ending').pipe(
          Effect.annotateLogs({ ...fieldsOf(run), reason }),
        );
        if (run.tell) yield* run.tell({ type: 'ending', protocol: PROTOCOL_VERSION, reason });
        return signalRunningGroup(group, 'SIGTERM');
      }
      if (Date.now() - run.ending.since < RUN_GRACE_MS) return;
      if (!run.ending.killed) {
        run.ending.killed = true;
        yield* Effect.logError('run did not end in time; killing it').pipe(
          Effect.annotateLogs(fieldsOf(run)),
        );
      }
      signalRunningGroup(group, 'SIGKILL');
    });

  const observe = (run: ActiveRun, host: Host) => {
    const { client, group, worktree, serial, leaseId, exclusive, startedAt } = run.record;
    if (!groupIsRunning(group)) return ended(run);
    if (run.ending) return stop(run, run.ending.reason);
    if (!isRunning(client)) return stop(run, 'client lost');
    if (leaseId && host.leaseOf(worktree, serial) !== leaseId) return stop(run, 'lease ended');
    if (exclusive && Date.now() - startedAt > RESERVATION_LIMIT_MS) {
      return stop(run, 'reservation over');
    }
    return Effect.void;
  };

  const start = (next: WaitingRun, leaseId: string | undefined) =>
    Effect.gen(function* () {
      const { request, client, group, serial, exclusive, tell, queuedAt } = next;
      const record: RunRecord = {
        ...requestOf(request),
        client,
        group,
        serial,
        exclusive,
        ...(leaseId ? { leaseId } : {}),
        startedAt: Date.now(),
        waitedMs: Math.max(0, Date.now() - queuedAt),
      };
      const run: ActiveRun = { record, tell };
      // The record first: a run that no record names would outlive a crash of the daemon unseen.
      yield* save(run, record);
      leave(request.requestId);
      active.set(record.requestId, run);
      const labels = { exclusive: String(exclusive) };
      yield* Metric.update(Metric.withAttributes(turnWait, labels), record.waitedMs / 1000);
      yield* Effect.logInfo('run started').pipe(
        Effect.annotateLogs({
          ...fieldsOf(run),
          waitedMs: record.waitedMs,
          ...(exclusive ? pressureFields() : {}),
        }),
      );
      yield* tell(turnOf(run));
    });

  /** Lets in everyone whose turn it is. A timing that cannot start yet holds back all who came after it. */
  const admit = (host: Host) =>
    Effect.gen(function* () {
      for (const next of [...waiting]) {
        if (reservation()) return;
        const busy = active.size + host.booting.length + expected.size > 0;
        if (next.exclusive && busy) return;
        const { worktree } = next.request;
        const leaseId = host.leaseOf(worktree, next.serial);
        if (leaseId || !isEmulator(next.serial)) {
          yield* start(next, leaseId);
          continue;
        }
        leave(next.request.requestId);
        yield* Effect.logWarning('run refused: its emulator has no lease').pipe(
          Effect.annotateLogs({ ...next.request, target: next.serial }),
        );
        yield* next.tell(UNLEASED);
      }
    });

  const tellWaiting = (host: Host) =>
    Effect.gen(function* () {
      const using = [...active.values()].map(({ record: { command, worktree } }) => ({
        command,
        worktree,
      }));
      const boots = [...host.booting, ...expected.values()].map((worktree) => ({
        command: 'start' as const,
        worktree,
      }));
      const timings: WaitingNews['behind'][number][] = [];
      for (const caller of waiting) {
        const { command, worktree } = caller.request;
        const message: WaitingNews = {
          type: 'waiting',
          protocol: PROTOCOL_VERSION,
          behind: caller.exclusive
            ? [...using, ...boots, ...timings]
            : [...(reservation() ? using : []), ...timings],
        };
        if (caller.exclusive) timings.push({ command, worktree });
        const told = JSON.stringify(message);
        if (told === caller.lastTold) continue;
        caller.lastTold = told;
        yield* caller.tell(message);
      }
    });

  return {
    busy: () => waiting.length + active.size > 0,

    /** Whether a run under this lease still lives. */
    under: (leaseId: string) =>
      [...active.values()].some(({ record }) => record.leaseId === leaseId),

    /** The worktree of a timing that a boot asked for at `arrivedAt` has to wait for. */
    reservedBefore: (arrivedAt: number) =>
      reservation()?.worktree ??
      waiting.find((run) => run.exclusive && run.arrivedAt <= arrivedAt)?.request.worktree,

    /** Takes over the runs of a daemon that is gone. They have gone on without it. */
    recover: Effect.gen(function* () {
      const { records, unreadable } = store.load();
      if (unreadable > 0) {
        yield* Effect.logWarning('unreadable run records').pipe(
          Effect.annotateLogs({ unreadable }),
        );
      }
      for (const record of records) {
        const run: ActiveRun = { record };
        active.set(record.requestId, run);
        yield* Effect.logInfo('run recovered').pipe(Effect.annotateLogs(fieldsOf(run)));
      }
    }),

    /** Ends what must end and starts what may start. Only the scheduler's one fiber calls it. */
    pump: (host: Host) =>
      Effect.gen(function* () {
        for (const run of [...active.values()]) yield* observe(run, host);
        if (host.serving) {
          // A turn that could not be recorded was not given. Its caller stays in line for the next round.
          yield* admit(host).pipe(Effect.catchTag('RecordNotSaved', logNotSaved));
          yield* tellWaiting(host);
        }
        yield* Metric.update(runsActive, active.size);
      }),

    /** Keeps the place of a run while it goes from its own emulator to `ask`. A later timing would slip in between. */
    expect: ({ requestId, worktree }: Request) =>
      Effect.sync(() => {
        expected.set(requestId, worktree);
      }),

    /** Puts a run in line, or gives it back the turn it has. False when its processes are not what it says. */
    ask: (request: Request, asked: Use, tell: Tell) =>
      Effect.gen(function* () {
        expected.delete(request.requestId);
        const own = active.get(request.requestId);
        if (own) {
          own.tell = tell;
          yield* Effect.logInfo('run given back to its request').pipe(
            Effect.annotateLogs(fieldsOf(own)),
          );
          yield* tell(turnOf(own));
          return true;
        }
        if (asked.held) {
          yield* tell(UNLEASED);
          return true;
        }
        const client = identify(asked.clientPid);
        const group = identify(asked.groupPid);
        if (!client || !group || groupOf(group.pid) !== group.pid) return false;
        const { serial, exclusive, waitedMs, sinceArrivalMs } = asked;
        const arrivedAt = Date.now() - sinceArrivalMs;
        const queuedAt = Date.now() - waitedMs;
        const entry = { request, arrivedAt, queuedAt, client, group, serial, exclusive, tell };
        const behind = waiting.findIndex((other) => other.arrivedAt > arrivedAt);
        waiting.splice(behind < 0 ? waiting.length : behind, 0, entry);
        yield* Effect.logInfo('run queued').pipe(
          Effect.annotateLogs({ target: serial, exclusive, waitedMs, waitingRuns: waiting.length }),
        );
        yield* poke;
        return true;
      }),

    /** Notes where a run leaves its evidence. Returns the lease it runs under. */
    evidence: (request: Request, path: string) =>
      Effect.gen(function* () {
        const run = active.get(request.requestId);
        const inside = path.startsWith(`${request.worktree}/.android-target/`);
        if (!run || !inside || normalize(path) !== path) return undefined;
        yield* save(run, { ...run.record, evidence: path });
        return run.record.leaseId;
      }),

    /** The client says that its run is over. */
    finished: (request: Request, exitCode: number) =>
      Effect.suspend(() => {
        const run = active.get(request.requestId);
        return run ? ended(run, exitCode) : Effect.void;
      }),

    disconnected: (request: Request) =>
      Effect.gen(function* () {
        expected.delete(request.requestId);
        if (leave(request.requestId)) yield* Effect.logInfo('run left the queue');
        yield* poke;
      }),

    /** Ends every run in a worktree. False when one would not end. */
    endIn: (worktree: string) =>
      Effect.gen(function* () {
        const until = Date.now() + END_LIMIT_MS;
        const inside = () => [...active.values()].filter((run) => run.record.worktree === worktree);
        for (const run of inside()) if (!run.ending) yield* stop(run, 'target stopping');
        while (inside().length > 0) {
          if (Date.now() > until) return false;
          yield* poke;
          yield* Effect.sleep('200 millis');
        }
        return true;
      }),

    state: (): RunState[] => [
      ...[...active.values()].map(({ record, ending }) => ({
        ...requestOf(record),
        stage: ending ? ('ending' as const) : ('running' as const),
        exclusive: record.exclusive,
        target: record.serial,
        ...(record.leaseId ? { leaseId: record.leaseId } : {}),
        waitedMs: record.waitedMs,
        ...(record.evidence ? { evidence: record.evidence } : {}),
      })),
      ...waiting.map(({ request, exclusive, serial, queuedAt }) => ({
        ...requestOf(request),
        stage: 'waiting' as const,
        exclusive,
        target: serial,
        waitedMs: Math.max(0, Date.now() - queuedAt),
      })),
    ],
  };
};
