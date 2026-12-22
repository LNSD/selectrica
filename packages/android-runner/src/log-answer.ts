// Answers one read. The daemon and a client without a daemon both answer here, so the two answers are the same.
import { Effect, Option, Schema, type Scope } from 'effect';
import { endedBy, readDevice, readEvidence } from './device-log.ts';
import { concerns, type Located, locate, openEvents } from './event-log.ts';
import { filesOf } from './lease.ts';
import { openTail } from './log-tail.ts';
import {
  Capacity,
  type End,
  type EndReason,
  type Entry,
  MetricValue,
  type ReadQuery,
  type RunnerEvent,
  type Subject,
} from './runner-protocol.ts';

const POLL = '250 millis';
/** The last lines of a run are written just after it reports its end. */
const LAST_WORDS = '500 millis';
/** android-stop takes the device away first, and reports its end within this time. */
const STOPPING = '30 seconds';

type DeviceQuery = Extract<ReadQuery, { log: 'emulator' | 'device' }>;
type Reading<E> = Effect.Effect<EndReason, E, Scope.Scope>;
type Snapshot = Extract<Entry, { log: 'metrics' }>;

/** What only a running daemon knows. */
export interface Source {
  /** Whether more can still be written: by the subject, or by anyone when there is none. */
  readonly isLive: (subject?: Subject) => boolean;
  /** The serial of the leased emulator that the subject uses in this worktree, once it has one. */
  readonly emulatorOf: (subject: Subject, worktree: string) => string | undefined;
  readonly metrics: Effect.Effect<Option.Option<Snapshot>>;
}

const decodeMetrics = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(MetricValue)), {
  errors: 'all',
});
const decodeCapacity = Schema.decodeUnknownOption(Schema.fromJsonString(Capacity), {
  errors: 'all',
});

/** Nothing is live, and the figures are the ones the last daemon left when it stopped. */
export const WITHOUT_DAEMON: Source = {
  isLive: () => false,
  emulatorOf: () => undefined,
  metrics: Effect.gen(function* () {
    let last = Option.none<Snapshot>();
    const events = yield* openEvents;
    yield* events.history(({ at, metrics, capacity }) =>
      Effect.sync(() => {
        if (metrics === undefined) return;
        const kept = decodeMetrics(metrics);
        if (Option.isSome(kept)) {
          last = Option.some({
            log: 'metrics',
            at: String(at),
            ...Option.match(decodeCapacity(capacity), {
              onNone: () => ({}),
              onSome: (left) => ({ capacity: left }),
            }),
            metrics: kept.value,
          });
        }
      }),
    );
    return last;
  }).pipe(Effect.scoped),
};

/** Holds the latest `limit` items of a log read from its start. */
function latest<A>(limit: number) {
  const items: A[] = [];
  let seen = 0;
  return {
    push(item: A) {
      seen++;
      items.push(item);
      if (items.length >= 2 * limit) items.splice(0, items.length - limit);
    },
    take: () => ({ items: items.slice(-limit), omitted: Math.max(0, seen - limit) }),
  };
}

/**
 * Sends what `query` asks for, one entry at a time, and says why it ended. The next entry waits for `emit`, so a
 * slow reader never makes this one read ahead.
 */
export const answer = <E>(
  query: ReadQuery,
  source: Source,
  emit: (entry: Entry) => Effect.Effect<void, E>,
): Effect.Effect<End, E> => {
  // Out here, so that an answer cut off by its time limit still reports it.
  let omitted = 0;

  const flush = <A>(
    held: ReturnType<typeof latest<A>>,
    send: (item: A) => Effect.Effect<void, E>,
  ) =>
    Effect.gen(function* () {
      const kept = held.take();
      omitted = kept.omitted;
      for (const item of kept.items) yield* send(item);
    });

  const untilOver = (subject: Subject | undefined, drain: Effect.Effect<void, E>) =>
    Effect.gen(function* () {
      while (source.isLive(subject)) {
        yield* drain;
        yield* Effect.sleep(POLL);
      }
      yield* Effect.sleep(LAST_WORDS);
      yield* drain;
      return endedBy('ended');
    });

  const readEvents = (wanted: Extract<ReadQuery, { log: 'events' }>): Reading<E> =>
    Effect.gen(function* () {
      const { subject, worktree, since, until, follow } = wanted;
      let known = subject === undefined;
      const matches = (event: RunnerEvent) => {
        if (subject && !concerns(event, subject)) return false;
        known = true;
        if (worktree !== undefined && event.worktree !== worktree) return false;
        const at = String(event.at);
        return (since === undefined || at >= since) && (until === undefined || at <= until);
      };
      const send = (event: RunnerEvent) => emit({ log: 'events', event });

      const held = latest<RunnerEvent>(wanted.lines);
      const events = yield* openEvents;
      yield* events.history((event) =>
        Effect.sync(() => {
          if (matches(event)) held.push(event);
        }),
      );
      if (!known) return endedBy('not-found');
      yield* flush(held, send);
      if (!follow) return endedBy('complete');
      const added = events.added((event) => (matches(event) ? send(event) : Effect.void));
      return yield* untilOver(subject, added);
    });

  const readEmulator = (located: Located, wanted: DeviceQuery): Reading<E> =>
    Effect.gen(function* () {
      const { subject, follow } = wanted;
      // The file belongs to the worktree, so until the subject has its emulator it holds the boot of another one.
      const booted = () =>
        located.hadEmulator || source.emulatorOf(subject, located.worktree) !== undefined;
      while (follow && !booted() && source.isLive(subject)) yield* Effect.sleep(POLL);
      const live = source.isLive(subject);
      if (!booted()) return endedBy(live ? 'no-device' : 'not-kept');
      if (located.overwritten) return endedBy('not-kept');
      const send = (line: string) => emit({ log: 'emulator', line });
      const log = yield* openTail(filesOf(located).emulatorLog);
      const held = latest<string>(wanted.lines);
      const hold = (line: string) => Effect.sync(() => held.push(line));
      if (log.inode === undefined && !(follow && live)) return endedBy('not-kept');
      if (!follow) {
        yield* log.once(hold);
        yield* flush(held, send);
        return endedBy('complete');
      }
      yield* log.drain(hold);
      yield* flush(held, send);
      return yield* untilOver(subject, log.drain(send));
    });

  const readApp = (located: Located, wanted: DeviceQuery): Reading<E> =>
    Effect.gen(function* () {
      const { subject, follow } = wanted;
      const send = (line: string) => emit({ log: 'device', line });
      const held = latest<string>(wanted.lines);
      const hold = (line: string) => Effect.sync(() => held.push(line));
      if (!source.isLive(subject)) {
        const kept = yield* readEvidence(located, hold);
        yield* flush(held, send);
        if (!kept) return endedBy('not-kept');
        return endedBy(follow ? 'ended' : 'complete');
      }
      const leasedSerial = () => source.emulatorOf(subject, located.worktree);
      if (!follow) {
        const reason = yield* readDevice(located, { leasedSerial, follow, each: hold });
        yield* flush(held, send);
        return reason;
      }
      return yield* Effect.raceFirst(
        untilOver(subject, Effect.void),
        Effect.gen(function* () {
          const reason = yield* readDevice(located, { leasedSerial, follow, each: send });
          yield* Effect.sleep(STOPPING);
          return reason;
        }),
      );
    });

  const read: Reading<E> = Effect.gen(function* () {
    if (query.log === 'metrics') {
      const snapshot = yield* source.metrics;
      if (Option.isNone(snapshot)) return endedBy('not-kept');
      yield* emit(snapshot.value);
      return endedBy('complete');
    }
    if (query.log === 'events') return yield* readEvents(query);
    const located = yield* locate(query.subject);
    if (Option.isNone(located)) return endedBy('not-found');
    return yield* query.log === 'emulator'
      ? readEmulator(located.value, query)
      : readApp(located.value, query);
  });

  return read.pipe(
    Effect.scoped,
    Effect.timeoutOrElse({
      duration: `${query.seconds} seconds`,
      orElse: () => Effect.succeed(endedBy('time-limit')),
    }),
    Effect.map((reason): End => ({ reason, omitted })),
  );
};
