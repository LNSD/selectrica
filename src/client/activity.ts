import {
  Clock,
  DateTime,
  Duration,
  Effect,
  type Exit,
  Option,
  Stream,
  SubscriptionRef,
} from 'effect';
import type { Failure } from './failure';
import type { LiveEndReason } from './live-end';
import type { LogoProblem } from './logo';
import type { Problem, StepId } from './server-check';
import type { NetworkType } from './signals';

/**
 * What each request is called in the record, in the app's words. A name comes from this list and never from the
 * request's URL, which can hold an identifier the record must not keep.
 */
export type RequestName =
  | 'check server address'
  | 'check server readiness'
  | 'read server capabilities'
  | 'send sign-in code'
  | 'check sign-in code'
  | 'check account'
  | 'renew session'
  | 'list access tokens'
  | 'withdraw access token'
  | 'load workspaces'
  | 'load agents'
  | 'load runtimes';

// Sent to an address the person is trying, so an answer says nothing about the current server.
const setupRequests: ReadonlySet<RequestName> = new Set([
  'check server address',
  'check server readiness',
]);

/** How a request or one try of it ended: a failure by its kind, or `stopped` by the app, as leaving a screen does. */
export type RequestEnd = 'succeeded' | 'stopped' | Failure['kind'];

/** One try of a request. */
export interface Try {
  /** When it was sent. */
  readonly at: DateTime.Utc;
  readonly duration: Duration.Duration;
  readonly end: RequestEnd;
  /** What the server answered, or none when no reply came. */
  readonly status: Option.Option<number>;
  /** The `X-Request-ID` it carried, which the server logged. */
  readonly requestId: string;
}

/** A call to the server with every try it took, in order: none when it was stopped before anything was sent. */
export interface RequestEntry {
  readonly _tag: 'Request';
  readonly name: RequestName;
  readonly at: DateTime.Utc;
  readonly duration: Duration.Duration;
  readonly end: RequestEnd;
  readonly tries: ReadonlyArray<Try>;
}

/** How a server check ended: passed, stopped by the person, or why it failed. */
export type CheckEnd = 'passed' | 'cancelled' | Problem['reason'];

/** Why a logo or picture a list asked for is not on the phone. */
export type LogoFailure = LogoProblem | 'not saved';

/** The images one list loaded, all in one entry. */
interface ImagesLoaded {
  readonly at: DateTime.Utc;
  readonly duration: Duration.Duration;
  readonly loaded: number;
  /** How many failed, for each reason that occurred. */
  readonly failed: Readonly<Partial<Record<LogoFailure, number>>>;
}

/** One thing the client did or was told by the phone. `at` is when it started. */
export type Entry =
  | RequestEntry
  | {
      readonly _tag: 'ServerCheck';
      readonly at: DateTime.Utc;
      readonly duration: Duration.Duration;
      /** The step it ended at. */
      readonly step: StepId;
      readonly end: CheckEnd;
    }
  | {
      readonly _tag: 'LiveConnectionEnded';
      readonly at: DateTime.Utc;
      readonly reason: LiveEndReason;
      /** How many dials failed after it, before one was accepted. */
      readonly redials: number;
      /** How many requests asked the server why, with no answer that stopped live updates. */
      readonly checks: number;
    }
  | {
      readonly _tag: 'NetworkChanged';
      readonly at: DateTime.Utc;
      readonly type: NetworkType;
      /** Whether the phone reported that it is online, or none when it did not say. */
      readonly online: Option.Option<boolean>;
    }
  | {
      readonly _tag: 'AppMoved';
      readonly at: DateTime.Utc;
      readonly to: 'background' | 'foreground';
    }
  /** The logos one refresh of the workspace list loaded (adr-019 decision 10). */
  | ({ readonly _tag: 'LogosLoaded' } & ImagesLoaded)
  /** The agent pictures one agent list loaded (adr-020 decision 13). */
  | ({ readonly _tag: 'PicturesLoaded' } & ImagesLoaded);

/** How a request to this server ended, and when; one the app stopped says nothing of the server, so it is not one. */
export interface Outcome {
  readonly at: DateTime.Utc;
  readonly end: Exclude<RequestEnd, 'stopped'>;
}

/** The end of a request that did not succeed. */
export interface FailedOutcome {
  readonly at: DateTime.Utc;
  readonly end: Failure['kind'];
}

/** What the requests so far say of the server: how the last one ended, and when one last succeeded. */
export interface Reached {
  /** How many have ended, so a reader can tell an older report from a newer one whatever the phone's clock does. */
  readonly ended: number;
  readonly last: Option.Option<Outcome>;
  readonly lastSuccess: Option.Option<DateTime.Utc>;
  /** The last one that did not succeed, kept after a later one does. */
  readonly lastFailure: Option.Option<FailedOutcome>;
}

/** How many entries the record keeps. */
export const activityLimit = 50;

/**
 * What the client did on one server, for diagnostics (adr-004 decision 14), in memory only. It belongs to the server's
 * session, so a change of server starts an empty one and nothing the old server's work still adds can reach it. No
 * entry has a field for a credential, an address, an identifier or anything the server wrote.
 */
export interface Activity {
  /** The last entries, the one that ended last first. */
  readonly entries: Effect.Effect<ReadonlyArray<Entry>>;
  /** When a request to this server last succeeded, kept after its entry has left the list. */
  readonly lastSuccess: Effect.Effect<Option.Option<DateTime.Utc>>;
  /** What the requests to this server say of it: now, then each time one ends, counted or with its own entry. */
  readonly reached: Stream.Stream<Reached>;
  readonly add: (entry: Entry) => Effect.Effect<void>;
  /** Counts a failed redial on the last live connection that ended, which adds no entry. */
  readonly countRedial: Effect.Effect<void>;
  /** Counts a request that asked why on that same entry. It can still be the last success. */
  readonly countCheck: (request: Entry) => Effect.Effect<void>;
  /**
   * Counts what a check of this server found, as a request's end counts. The check adds its own entry, which alone says
   * nothing of this server, since setup checks another address.
   */
  readonly countFinding: (end: Outcome['end']) => Effect.Effect<void>;
}

interface Kept {
  readonly entries: ReadonlyArray<Entry>;
  readonly reached: Reached;
}

/** What is known of the server, now that `outcome` came after `reached`. */
const reachedWith = (reached: Reached, outcome: Outcome): Reached => {
  const { at, end } = outcome;
  const next = { ...reached, ended: reached.ended + 1, last: Option.some(outcome) };
  return end === 'succeeded'
    ? { ...next, lastSuccess: Option.some(at) }
    : { ...next, lastFailure: Option.some({ at, end }) };
};

/** What the requests say of the server, now that `entry` ended. */
const reachedAfter = ({ reached }: Kept, entry: Entry): Reached => {
  if (entry._tag !== 'Request' || entry.end === 'stopped' || setupRequests.has(entry.name))
    return reached;
  return reachedWith(reached, {
    at: DateTime.addDuration(entry.at, entry.duration),
    end: entry.end,
  });
};

/** Adds one to a count of the newest live connection's end; nothing when it has left the list. */
const counted = (entries: ReadonlyArray<Entry>, count: 'redials' | 'checks') => {
  const newest = entries.findIndex((entry) => entry._tag === 'LiveConnectionEnded');
  return entries.map((entry, index) =>
    index === newest && entry._tag === 'LiveConnectionEnded'
      ? { ...entry, [count]: entry[count] + 1 }
      : entry,
  );
};

export const makeActivity: Effect.Effect<Activity> = Effect.map(
  SubscriptionRef.make<Kept>({
    entries: [],
    reached: {
      ended: 0,
      last: Option.none(),
      lastSuccess: Option.none(),
      lastFailure: Option.none(),
    },
  }),
  (ref) => ({
    entries: Effect.map(SubscriptionRef.get(ref), ({ entries }) => entries),
    lastSuccess: Effect.map(SubscriptionRef.get(ref), ({ reached }) => reached.lastSuccess),
    reached: SubscriptionRef.changes(ref).pipe(
      Stream.map(({ reached }) => reached),
      // An entry that is no request leaves the same value, which tells nothing new.
      Stream.changesWith((a, b) => a === b),
    ),
    add: (entry) =>
      SubscriptionRef.update(ref, (kept) => ({
        entries: [entry, ...kept.entries].slice(0, activityLimit),
        reached: reachedAfter(kept, entry),
      })),
    countRedial: SubscriptionRef.update(ref, (kept) => ({
      ...kept,
      entries: counted(kept.entries, 'redials'),
    })),
    countCheck: (request) =>
      SubscriptionRef.update(ref, (kept) => ({
        entries: counted(kept.entries, 'checks'),
        reached: reachedAfter(kept, request),
      })),
    countFinding: (end) =>
      Effect.flatMap(DateTime.now, (at) =>
        SubscriptionRef.update(ref, (kept) => ({
          ...kept,
          reached: reachedWith(kept.reached, { at, end }),
        })),
      ),
  }),
);

/** The whole milliseconds since a reading of the monotonic clock. */
export const elapsedSince = (started: bigint) =>
  Effect.map(Clock.monotonicTimeNanos, (now) =>
    Duration.millis(Math.round(Number(now - started) / 1e6)),
  );

/** Times an effect and gives `end` its exit, its start and its duration, however it ends. */
export const timed =
  <A, E, R2>(
    end: (
      exit: Exit.Exit<A, E>,
      times: { readonly at: DateTime.Utc; readonly duration: Duration.Duration },
    ) => Effect.Effect<void, never, R2>,
  ) =>
  <R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | R2> =>
    Effect.gen(function* () {
      const at = yield* DateTime.now;
      const started = yield* Clock.monotonicTimeNanos;
      return yield* Effect.onExit(effect, (exit) =>
        Effect.flatMap(elapsedSince(started), (duration) => end(exit, { at, duration })),
      );
    });
