import type { Socket } from 'node:net';
import { Cause, Data, Effect, Queue, Schema } from 'effect';
import type { PHASES } from './android-phases.ts';

/** Raise it when a message changes shape. A daemon and a client of two versions never cooperate. */
export const PROTOCOL_VERSION = 4;

const MAX_LINE_BYTES = 64 * 1024;

const protocol = Schema.Literal(PROTOCOL_VERSION);
export const Uuid = Schema.String.check(Schema.isUUID(4));
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const Milliseconds = Count;
const shortText = (pattern: RegExp) => Schema.String.check(Schema.isPattern(pattern));

const AbsolutePath = shortText(/^\/[^\p{Cc}]{0,1023}$/u);

export const COMMANDS = [
  'start',
  'status',
  'stop',
  'loop',
  'test',
  'self-hosted',
  'profile',
  'trace',
] as const;
export const Command = Schema.Literals(COMMANDS);
export type Command = typeof Command.Type;

/** Names a request in every event of the client and the daemon. */
export const Correlation = Schema.Struct({
  runId: Uuid,
  requestId: Uuid,
  host: shortText(/^[\w.-]{1,255}$/),
  worktree: AbsolutePath,
  revision: shortText(/^([0-9a-f]{40}|unknown)$/),
});
export type Correlation = typeof Correlation.Type;
/** Only the fields of the correlation, out of a value that holds more. */
export const correlationOf = ({ runId, requestId, host, worktree, revision }: Correlation) => ({
  runId,
  requestId,
  host,
  worktree,
  revision,
});

const Target = shortText(/^[\w.:-]{1,128}$/);

export const PhaseTotals = Schema.Struct({
  waiting: Milliseconds,
  boot: Milliseconds,
  execution: Milliseconds,
  cleanup: Milliseconds,
} satisfies Record<(typeof PHASES)[number], typeof Milliseconds>);

/** The steps the runner repeats on its own. A client reports how often it did, by step. */
export const RETRIED = ['daemon', 'port', 'boot', 'stop', 'maestro'] as const;
export const Retried = Schema.Literals(RETRIED);
export type Retried = typeof Retried.Type;
const RetryCounts = Schema.Record(Retried, Count);
export type RetryCounts = typeof RetryCounts.Type;

const Hello = Schema.Struct({
  type: Schema.Literal('hello'),
  protocol,
  command: Command,
  ...Correlation.fields,
  trace: shortText(/^[0-9a-f]{32}$/),
  span: shortText(/^[0-9a-f]{16}$/),
});
export const Finish = Schema.Struct({
  type: Schema.Literal('finish'),
  protocol,
  exitCode: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
  phases: PhaseTotals,
  retries: RetryCounts,
  target: Schema.optionalKey(Target),
  /** An `android-stop` that ended this worktree's own target. */
  released: Schema.Boolean,
});
const Pid = Schema.Int.check(Schema.isGreaterThan(1));
/**
 * Asks for an emulator. The same request ID is the same request: sent again after a lost connection, it keeps the
 * lease it had or its place by `waitedMs`, the time it has waited so far.
 */
const Acquire = Schema.Struct({
  type: Schema.Literal('acquire'),
  protocol,
  waitedMs: Milliseconds,
  clientPid: Pid,
  launcherPid: Pid,
  /** The process the emulator belongs to once it is ready. Without one it belongs to the worktree. */
  ownerPid: Schema.optionalKey(Pid),
});
export type Acquire = typeof Acquire.Type;
const Booting = Schema.Struct({
  type: Schema.Literal('booting'),
  protocol,
  pid: Pid,
  serial: Target,
  attempt: Schema.Int,
});
export type Booting = typeof Booting.Type;

/** One line that is compared or shown. Nothing opens or runs what it names. */
const Fact = shortText(/^[^\p{Cc}]{0,500}$/u);
/** What an emulator can render with. Each has a baseline of its own. */
export const RENDERERS = ['software', 'host'] as const;
export const Renderer = Schema.Literals(RENDERERS);
export type Renderer = typeof Renderer.Type;

/** What a saved boot depends on, as the worktree that will boot it sees it. */
export const BaselineFacts = Schema.Struct({
  sdk: Fact,
  emulator: Fact,
  image: Fact,
  cores: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 64 })),
  flags: Fact,
  renderer: Renderer,
  /** The GPU and its driver, for the host renderer. */
  gpu: Schema.optionalKey(Schema.Struct({ adapter: Fact, driver: Fact })),
  /** The hash of the public ADB key the guest trusts. Empty when there is no key. */
  adbKey: shortText(/^([0-9a-f]{64})?$/),
});
export type BaselineFacts = typeof BaselineFacts.Type;

/** Asks for an AVD in the worktree for the next boot, whatever was there before. */
const PrepareAvd = Schema.Struct({
  type: Schema.Literal('prepare-avd'),
  protocol,
  facts: BaselineFacts,
  /** Which boot of this start it is for. Only the first one trusts a snapshot or builds a baseline. */
  attempt: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2 })),
  /** How long this start can still wait for a baseline that another worktree builds. */
  waitMs: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 24 * 3_600_000 })),
});
export type PrepareAvd = typeof PrepareAvd.Type;
/** The new AVD has settled, saved its snapshot and shut down. `drawnWith` is the renderer that its emulator named. */
const BaselineBuilt = Schema.Struct({
  type: Schema.Literal('baseline-built'),
  protocol,
  drawnWith: Fact,
});
const BaselineFailed = Schema.Struct({
  type: Schema.Literal('baseline-failed'),
  protocol,
  reason: Fact,
});
/**
 * An `android-stop` whose emulator is gone has the AVD of its lease deleted. `unleased` when there is no lease,
 * `avd-refused` when it is kept.
 */
const DiscardAvd = Schema.Struct({ type: Schema.Literal('discard-avd'), protocol });
/** The emulator has booted. Once this is recorded, the lease outlives the command that asked for it. */
const Ready = Schema.Struct({
  type: Schema.Literal('ready'),
  protocol,
  boot: Schema.Literals(['snapshot', 'cold']),
  /** Why the boot was a cold one. */
  reason: Schema.optionalKey(Fact),
  /** The renderer that the emulator named, with its adapter and driver. */
  drawnWith: Fact,
});
export type Ready = typeof Ready.Type;
export type Finish = typeof Finish.Type;
/**
 * Asks for a turn on a target: to run against it while no timing is taken, or to be the only one that runs. `held`
 * means that this request already had its turn and lost only the connection.
 */
const Use = Schema.Struct({
  type: Schema.Literal('use'),
  protocol,
  waitedMs: Milliseconds,
  /** Since the command asked for a device. A boot in between does not cost it its place. */
  sinceArrivalMs: Milliseconds,
  held: Schema.Boolean,
  clientPid: Pid,
  /** The leader of the process group that does the work. The daemon ends that group when the turn is over. */
  groupPid: Pid,
  exclusive: Schema.Boolean,
  serial: Target,
});
export type Use = typeof Use.Type;
/** Where the run leaves its evidence. Nothing answers it. */
const Evidence = Schema.Struct({ type: Schema.Literal('evidence'), protocol, path: AbsolutePath });
/** Ends every run in this worktree, before its target goes away. */
const EndRuns = Schema.Struct({ type: Schema.Literal('end-runs'), protocol });
const StatusQuery = Schema.Struct({ type: Schema.Literal('status'), protocol });

/** Whose logs are read. */
export const Subject = Schema.Struct({
  by: Schema.Literals(['request', 'run', 'lease']),
  id: Uuid,
});
export type Subject = typeof Subject.Type;

const Timestamp = Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/));

export const MAX_READ_LINES = 5000;
const MAX_READ_SECONDS = 3600;
const bounds = {
  /** How many of the latest lines to send. Lines written while following are not counted. */
  lines: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_READ_LINES })),
  /** The answer ends after this long, finished or not. */
  seconds: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_READ_SECONDS })),
  follow: Schema.Boolean,
};

/** What a reader asks for. It names IDs and filters: the worktree is compared with events, never opened. */
export const ReadQuery = Schema.Union([
  Schema.Struct({
    log: Schema.Literal('events'),
    subject: Schema.optionalKey(Subject),
    worktree: Schema.optionalKey(Correlation.fields.worktree),
    since: Schema.optionalKey(Timestamp),
    until: Schema.optionalKey(Timestamp),
    ...bounds,
  }),
  // One member for each log, so that a wrong value is reported for the log that was asked for.
  Schema.Struct({ log: Schema.Literal('emulator'), subject: Subject, ...bounds }),
  Schema.Struct({ log: Schema.Literal('device'), subject: Subject, ...bounds }),
  Schema.Struct({ log: Schema.Literal('metrics'), seconds: bounds.seconds }),
]);
export type ReadQuery = typeof ReadQuery.Type;
const Read = Schema.Struct({ type: Schema.Literal('read'), protocol, query: ReadQuery });

/** What a connection may open with. */
export const Opening = Schema.Union([Hello, StatusQuery, Read]);
/** What may follow a `hello`. */
export const Following = Schema.Union([
  Acquire,
  PrepareAvd,
  BaselineBuilt,
  BaselineFailed,
  Booting,
  Ready,
  DiscardAvd,
  Use,
  Evidence,
  EndRuns,
  Finish,
]);

/** The part of a first message that every version keeps, so two versions can name each other. */
export const Envelope = Schema.Struct({ type: Schema.String, protocol: Schema.Int });

export const Incompatible = Schema.Struct({
  type: Schema.Literal('incompatible'),
  protocol: Schema.Int,
});
const Rejected = Schema.Struct({ type: Schema.Literal('rejected'), protocol });
const Welcome = Schema.Struct({
  type: Schema.Literal('welcome'),
  protocol,
  daemonId: Uuid,
  daemonPid: Schema.Int,
});
/** Answers every message of a request that asks for nothing. */
const Recorded = Schema.Struct({
  type: Schema.Literal('recorded'),
  protocol,
  /** Something the user should know about it. */
  note: Schema.optionalKey(Schema.String),
});

/** What takes up one place of the limit. */
const Holder = Schema.Struct({
  worktree: Schema.String,
  managed: Schema.Boolean,
  pid: Schema.optionalKey(Schema.Int),
  target: Schema.optionalKey(Schema.String),
});
export type Holder = typeof Holder.Type;
const Queued = Schema.Struct({
  type: Schema.Literal('queued'),
  protocol,
  place: Schema.Int,
  limit: Schema.Int,
  holders: Schema.Array(Holder),
  /** The worktree whose timing no boot may disturb now. */
  reservedFor: Schema.optionalKey(Schema.String),
});
export type Queued = typeof Queued.Type;
const Granted = Schema.Struct({
  type: Schema.Literal('granted'),
  protocol,
  leaseId: Uuid,
  slot: Schema.Int,
});
export type Granted = typeof Granted.Type;
/** The worktree already has an emulator, so it gets no second one. */
const Occupied = Schema.Struct({
  type: Schema.Literal('occupied'),
  protocol,
  pid: Schema.optionalKey(Schema.Int),
});
export type Occupied = typeof Occupied.Type;

/** Another worktree builds or copies the baseline this start needs. */
const AvdWaiting = Schema.Struct({ type: Schema.Literal('avd-waiting'), protocol });
/**
 * What the worktree's next boot is:
 *
 *   build     there is nothing there; create an AVD, settle it, save `snapshot` and report the baseline
 *   restore   a copy of the baseline is there; load `snapshot`
 *   copy      a copy of the baseline is there; boot it cold
 *   new       there is nothing there; create an AVD and boot it cold
 *
 * `reason` says why it is not `restore`. For `restore` it says how to rebuild the baseline if the snapshot does not load.
 */
const AvdPlaced = Schema.Struct({
  type: Schema.Literal('avd'),
  protocol,
  place: Schema.Literals(['build', 'restore', 'copy', 'new']),
  snapshot: Schema.String,
  reason: Schema.String,
});
export type AvdPlaced = typeof AvdPlaced.Type;
const AvdRefused = Schema.Struct({
  type: Schema.Literal('avd-refused'),
  protocol,
  reason: Schema.String,
});
export type AvdNews = typeof AvdWaiting.Type | AvdPlaced | typeof AvdRefused.Type;

/** What a run waits for: other runs, boots, or a timing that is taken or came first. */
const Waiting = Schema.Struct({
  type: Schema.Literal('waiting'),
  protocol,
  behind: Schema.Array(Schema.Struct({ command: Command, worktree: Schema.String })),
});
export type Waiting = typeof Waiting.Type;
/** The run may start. A physical device has no lease. */
const Turn = Schema.Struct({
  type: Schema.Literal('turn'),
  protocol,
  leaseId: Schema.optionalKey(Uuid),
});
export type Turn = typeof Turn.Type;
/** There is no lease, or not any more, on the target or in the worktree. */
const Unleased = Schema.Struct({ type: Schema.Literal('unleased'), protocol });
export type Unleased = typeof Unleased.Type;
/** The daemon is ending the run, and why. */
const Ending = Schema.Struct({ type: Schema.Literal('ending'), protocol, reason: Schema.String });
export type Ending = typeof Ending.Type;

const RunState = Schema.Struct({
  ...Correlation.fields,
  command: Command,
  stage: Schema.Literals(['waiting', 'running', 'ending']),
  exclusive: Schema.Boolean,
  target: Schema.String,
  leaseId: Schema.optionalKey(Uuid),
  waitedMs: Schema.Number,
  evidence: Schema.optionalKey(Schema.String),
});
export type RunState = typeof RunState.Type;

const LeaseState = Schema.Struct({
  ...Correlation.fields,
  leaseId: Uuid,
  stage: Schema.String,
  grantedAt: Schema.String,
  target: Schema.optionalKey(Schema.String),
  emulatorPid: Schema.optionalKey(Schema.Int),
  ownerPid: Schema.optionalKey(Schema.Int),
  emulatorLog: Schema.String,
  evidence: Schema.String,
  runEvidence: Schema.Array(Schema.String),
  /** Where its AVD comes from: `placing` while that is undecided, `building`, `baseline` or `new`, and the renderer. */
  avd: Schema.optionalKey(Schema.String),
  bootMs: Schema.optionalKey(Schema.Number),
  cpuMs: Schema.optionalKey(Schema.Number),
  peakMemoryBytes: Schema.optionalKey(Schema.Number),
  /** Set when stopping could not be confirmed. The capacity stays counted as used. */
  unconfirmed: Schema.Boolean,
});
export type LeaseState = typeof LeaseState.Type;

export const MetricValue = Schema.Struct({
  name: Schema.String,
  labels: Schema.Record(Schema.String, Schema.String),
  values: Schema.Record(Schema.String, Schema.Number),
});
export type MetricValue = typeof MetricValue.Type;

export const DaemonState = Schema.Struct({
  type: Schema.Literal('state'),
  protocol,
  daemonId: Uuid,
  daemonPid: Schema.Int,
  worktree: Schema.String,
  revision: Schema.String,
  startedAt: Schema.String,
  active: Schema.Array(
    Schema.Struct({ command: Command, startedAt: Schema.String, ...Correlation.fields }),
  ),
  emulatorLimit: Schema.Int,
  staggerBoots: Schema.Boolean,
  queue: Schema.Array(Schema.Struct({ ...Correlation.fields, waitedMs: Schema.Number })),
  leases: Schema.Array(LeaseState),
  /** Everything that uses a target or waits for its turn, in order. */
  runs: Schema.Array(RunState),
  /** What counts against the limit without a lease, such as the emulator of an older worktree. */
  unmanaged: Schema.Array(Holder),
  metrics: Schema.Array(MetricValue),
});
export type DaemonState = typeof DaemonState.Type;

/** How much of the host's room for emulators is taken, and by which leases. */
export const Capacity = Schema.Struct({
  emulatorLimit: Schema.Int,
  /** Leased or not: an emulator of an older worktree takes a place too. */
  emulatorsInUse: Schema.Int,
  queueDepth: Schema.Int,
  leases: Schema.Array(LeaseState),
});
export type Capacity = typeof Capacity.Type;

/** One event of the shared log, as it was written. */
export const RunnerEvent = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]),
);
export type RunnerEvent = typeof RunnerEvent.Type;

export const Entry = Schema.Union([
  Schema.Struct({ log: Schema.Literal('events'), event: RunnerEvent }),
  Schema.Struct({ log: Schema.Literals(['emulator', 'device']), line: Schema.String }),
  Schema.Struct({
    log: Schema.Literal('metrics'),
    /** When the figures were taken: now, or when the last daemon stopped. */
    at: Schema.String,
    /** Missing when the last daemon was from a revision that did not leave it. */
    capacity: Schema.optionalKey(Capacity),
    metrics: Schema.Array(MetricValue),
  }),
]);
export type Entry = typeof Entry.Type;

/** Why an answer ended. Every answer ends with exactly one of these. */
export const EndReason = Schema.Literals([
  /** Everything asked for was sent. */
  'complete',
  /** What was followed is over. */
  'ended',
  'time-limit',
  /** No event on this host names the ID. */
  'not-found',
  /** The log was never written, or a later run replaced it. */
  'not-kept',
  /** There is no device to read yet. Asking again later can work. */
  'no-device',
  /** The app is not on the device, or its worktree does not say which app it is. */
  'app-not-installed',
  'adb-unavailable',
  'device-lost',
  'too-many-readers',
  /** The reader was too slow, so the daemon dropped it. */
  'dropped',
  'daemon-exited',
]);
export type EndReason = typeof EndReason.Type;
export const End = Schema.Struct({
  reason: EndReason,
  /** Older lines that matched and were left out. */
  omitted: Schema.Int,
});
export type End = typeof End.Type;

const Reading = Schema.Struct({ type: Schema.Literal('reading'), protocol, daemonId: Uuid });
const EntryMessage = Schema.Struct({ type: Schema.Literal('entry'), protocol, entry: Entry });
const EndMessage = Schema.Struct({ type: Schema.Literal('end'), protocol, end: End });

export const Reply = Schema.Union([
  Welcome,
  Queued,
  Granted,
  Occupied,
  AvdWaiting,
  AvdPlaced,
  AvdRefused,
  Waiting,
  Turn,
  Unleased,
  Ending,
  Recorded,
  DaemonState,
  Reading,
  EntryMessage,
  EndMessage,
  Rejected,
  Incompatible,
]);
export type Reply = typeof Reply.Type;
export type Message = typeof Opening.Type | typeof Following.Type | Reply;

export class ConnectionClosed extends Data.TaggedError('ConnectionClosed') {}
export class InvalidMessage extends Data.TaggedError('InvalidMessage')<{
  readonly cause: unknown;
}> {}

/** Decodes one line of the connection. Unknown fields are dropped, never logged. */
export const decodeLine = <A>(schema: Schema.Decoder<A>, line: string) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema), { errors: 'all' })(line).pipe(
    Effect.mapError((cause) => new InvalidMessage({ cause })),
  );

/** One JSON message per line, in both directions. */
export const openLines = (socket: Socket) =>
  Effect.gen(function* () {
    const lines = yield* Queue.unbounded<string, ConnectionClosed>();
    let pending = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      const parts = (pending + chunk).split('\n');
      pending = parts.pop() ?? '';
      Queue.offerAllUnsafe(lines, parts);
      if (pending.length > MAX_LINE_BYTES) socket.destroy();
    });
    // 'close' follows 'error', and is the one end every reader sees.
    socket.on('error', () => {});
    socket.on('close', () => Queue.failCauseUnsafe(lines, Cause.fail(new ConnectionClosed())));
    return {
      next: Queue.take(lines),
      send: (message: Message) =>
        Effect.sync(() => {
          socket.write(`${JSON.stringify(message)}\n`);
        }),
    };
  });
