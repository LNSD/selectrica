// What the daemon does about the AVD of a lease: it places one for each boot, builds the baseline when there is none
// that fits, and deletes what the lease leaves. The launcher boots the emulator, looks at the guest and reports it.
import { Effect, Exit, Fiber, Metric, Result, Scope, Semaphore } from 'effect';
import { AvdUnavailable, discardAvd } from './avd-copy.ts';
import {
  type BaselineFailed,
  baselineOf,
  copyBaseline,
  drawnWithOf,
  lockBaseline,
  markStale,
  publishBaseline,
  SNAPSHOT,
  staleness,
  sweepStaging,
} from './baseline-store.ts';
import { fieldsOf, type Lease, update } from './lease.ts';
import type { RecordNotSaved } from './record-store.ts';
import {
  type AvdNews,
  type AvdPlaced,
  type BaselineFacts,
  PROTOCOL_VERSION,
  type PrepareAvd,
  type Ready,
  type Renderer,
} from './runner-protocol.ts';

/** How long a start waits for others to finish with a baseline that it only wants to copy, or has built. */
const SHORT_WAIT_MS = 60_000;

const steps = Metric.counter('android_avd_steps_total', { incremental: true });

/** Logs a step in the life of an AVD or a baseline, with its lease, and counts it. */
const note = (step: string, lease: Lease, fields: Record<string, string | number> = {}) =>
  Effect.andThen(
    Metric.update(Metric.withAttributes(steps, { step }), 1),
    Effect.logInfo(step).pipe(Effect.annotateLogs({ ...fieldsOf(lease), ...fields })),
  );

type Tell = (
  message: AvdNews | { type: 'recorded'; protocol: typeof PROTOCOL_VERSION },
) => Effect.Effect<void>;
type Failure = AvdUnavailable | BaselineFailed | RecordNotSaved;

const reasonOf = (failure: Failure) =>
  failure._tag === 'RecordNotSaved' ? `cannot write ${failure.file}` : failure.reason;

const setSource = (lease: Lease, source: 'placing' | 'building' | 'baseline' | 'new') => {
  const { avd } = lease.record;
  return avd ? update(lease, { avd: { ...avd, source } }) : Effect.void;
};

/** What a boot starts from: a baseline that this start has to build first, a copy of one, or neither. */
type Choice =
  | { readonly from: 'build'; readonly reason: string }
  | { readonly from: 'copy'; readonly hasSnapshot: boolean; readonly copyMs: number }
  | { readonly from: 'none'; readonly reason: string };

const STILL_LOCKED: Choice = { from: 'none', reason: 'the baseline is still locked' };

/** Copies the baseline when it fits. Says why not otherwise. */
const copyIfCurrent = (facts: BaselineFacts, worktree: string, waitMs: number) =>
  Effect.gen(function* () {
    yield* lockBaseline(facts.renderer, { shared: true, waitMs });
    const stale = staleness(facts);
    if (stale) return { from: 'none', reason: stale } satisfies Choice;
    const started = Date.now();
    const hasSnapshot = yield* copyBaseline(facts.renderer, worktree);
    return { from: 'copy', hasSnapshot, copyMs: Date.now() - started } satisfies Choice;
  }).pipe(
    Effect.scoped,
    Effect.catchTag('LockBusy', () => Effect.succeed(STILL_LOCKED)),
  );

export const makeLeaseAvds = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  /** What is being done for a lease right now. At most one thing. */
  const work = new Map<string, Fiber.Fiber<void>>();
  /**
   * An `android-stop` and the end of its lease can come together: the second finds nothing left to delete.
   * One for all leases is enough: a deletion takes a moment.
   */
  const deleting = yield* Semaphore.make(1);
  /** The exclusive lock of each lease that builds. */
  const builds = new Map<string, Scope.Closeable>();

  const unlock = ({ record: { leaseId } }: Lease) =>
    Effect.suspend(() => {
      const held = builds.get(leaseId);
      builds.delete(leaseId);
      return held ? Scope.close(held, Exit.void) : Effect.void;
    });

  /** Takes the lock to build. It stays with the lease until `unlock`. False when someone else kept it. */
  const lockToBuild = ({ record: { leaseId } }: Lease, renderer: Renderer, waitMs: number) =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        if (builds.has(leaseId)) return true;
        const held = yield* Scope.make();
        yield* restore(lockBaseline(renderer, { waitMs }).pipe(Scope.provide(held)));
        builds.set(leaseId, held);
        return true;
      }),
    ).pipe(Effect.catchTag('LockBusy', () => Effect.succeed(false)));

  /** Stops what is being done for a lease, and waits until it has stopped. */
  const abandon = (lease: Lease) =>
    Effect.gen(function* () {
      const { leaseId } = lease.record;
      const running = work.get(leaseId);
      work.delete(leaseId);
      if (running) yield* Fiber.interrupt(running);
      yield* unlock(lease);
    });

  /** Does something for a lease beside its connection, so that a client that is lost can end it. */
  const begin = (lease: Lease, tell: Tell, job: Effect.Effect<void, Failure>) =>
    Effect.gen(function* () {
      const { leaseId } = lease.record;
      // The same question again, from a client that lost its connection.
      const earlier = work.get(leaseId);
      if (earlier) yield* Fiber.interrupt(earlier);
      const fiber = yield* job.pipe(
        Effect.catch((failure) =>
          Effect.gen(function* () {
            const reason = reasonOf(failure);
            yield* Effect.logError('avd step failed').pipe(
              Effect.annotateLogs({ ...fieldsOf(lease), reason }),
            );
            yield* tell({ type: 'avd-refused', protocol: PROTOCOL_VERSION, reason });
          }),
        ),
        Effect.forkIn(scope),
      );
      work.set(leaseId, fiber);
    });

  const failedBuild = (lease: Lease, reason: string) =>
    Effect.gen(function* () {
      const { avd } = lease.record;
      if (!avd) return;
      const { renderer } = avd.facts;
      yield* update(lease, { avd: { ...avd, source: 'placing', failed: { renderer, reason } } });
      yield* unlock(lease);
      yield* note('baseline build failed', lease, { renderer, reason });
    });

  /** Deletes the AVD of a lease whose emulator is gone. */
  const discard = (lease: Lease, reason: string) =>
    Effect.gen(function* () {
      if (yield* discardAvd(lease.record.worktree)) yield* note('avd discarded', lease, { reason });
    }).pipe(Semaphore.withPermits(deleting, 1));

  const logKept = (lease: Lease, { reason }: AvdUnavailable) =>
    Effect.logError('avd not discarded').pipe(Effect.annotateLogs({ ...fieldsOf(lease), reason }));

  /** Decides what the next boot starts from, and copies the baseline if that is it. For `build` it holds the lock. */
  const choose = (lease: Lease, { facts, attempt, waitMs }: PrepareAvd, tell: Tell) =>
    Effect.gen(function* () {
      const { worktree, avd } = lease.record;
      const { renderer } = facts;
      const copied: Choice = yield* copyIfCurrent(facts, worktree, 0);
      if (copied.from === 'copy') return copied;

      const failure = avd?.failed?.renderer === renderer ? avd.failed.reason : undefined;
      const mayBuild = attempt === 1 && waitMs > 0 && failure === undefined;
      if (!mayBuild) {
        // Another worktree may be about to finish the one it builds.
        const later: Choice = yield* copyIfCurrent(facts, worktree, SHORT_WAIT_MS);
        if (later.from === 'copy' || failure === undefined) return later;
        const reason = `the baseline could not be built: ${failure}`;
        return { from: 'none', reason } satisfies Choice;
      }

      if (!(yield* lockToBuild(lease, renderer, 0))) {
        yield* note('waiting for the baseline', lease, { renderer });
        yield* tell({ type: 'avd-waiting', protocol: PROTOCOL_VERSION });
        if (!(yield* lockToBuild(lease, renderer, waitMs))) return STILL_LOCKED;
      }
      // Whoever had the lock may have built what this start needs.
      const stale = staleness(facts);
      if (stale) return { from: 'build', reason: stale } satisfies Choice;
      yield* unlock(lease);
      return yield* copyIfCurrent(facts, worktree, SHORT_WAIT_MS);
    });

  const place = (lease: Lease, asked: PrepareAvd, tell: Tell) =>
    Effect.gen(function* () {
      const { facts, attempt } = asked;
      const { renderer } = facts;
      const answer = (placed: AvdPlaced['place'], reason: string) =>
        tell({
          type: 'avd',
          protocol: PROTOCOL_VERSION,
          place: placed,
          snapshot: SNAPSHOT,
          reason,
        });

      // On disk before the first file: whatever happens next, the end of the lease deletes it.
      yield* update(lease, { avd: { ...lease.record.avd, facts, source: 'placing' } });
      yield* unlock(lease);
      yield* discard(lease, 'new boot');

      const choice: Choice = yield* choose(lease, asked, tell);
      if (choice.from === 'build') {
        yield* setSource(lease, 'building');
        yield* note('baseline building', lease, { renderer, reason: choice.reason });
        return yield* answer('build', choice.reason);
      }
      if (choice.from === 'none') {
        yield* setSource(lease, 'new');
        yield* note('avd without a baseline', lease, { renderer, reason: choice.reason });
        return yield* answer('new', choice.reason);
      }
      yield* setSource(lease, 'baseline');
      yield* note('baseline copied', lease, { renderer, copyMs: choice.copyMs });
      const rebuild = `to rebuild the baseline, delete ${baselineOf(renderer)}`;
      if (attempt === 1 && choice.hasSnapshot) return yield* answer('restore', rebuild);
      const reason = choice.hasSnapshot
        ? 'the first boot failed'
        : `the baseline has no snapshot; ${rebuild}`;
      yield* note('snapshot not used', lease, { renderer, reason });
      yield* answer('copy', reason);
    });

  const publish = (lease: Lease, drawnWith: string, tell: Tell) =>
    Effect.gen(function* () {
      const { avd, worktree } = lease.record;
      // Told before a connection was lost, and done.
      if (avd?.source === 'building') {
        const { facts } = avd;
        const { renderer } = facts;
        // A daemon that took this lease over may not have the lock yet.
        const locked = yield* lockToBuild(lease, renderer, SHORT_WAIT_MS);
        const built = locked
          ? yield* Effect.result(
              staleness(facts) ? publishBaseline(facts, worktree, drawnWith) : Effect.void,
            )
          : Result.fail({ reason: 'the baseline is still locked' });
        if (Result.isFailure(built)) {
          const { reason } = built.failure;
          yield* failedBuild(lease, reason);
          return yield* tell({ type: 'avd-refused', protocol: PROTOCOL_VERSION, reason });
        }
        yield* setSource(lease, 'placing');
        yield* unlock(lease);
        yield* note('baseline published', lease, { renderer, drawnWith });
      }
      yield* tell({ type: 'recorded', protocol: PROTOCOL_VERSION });
    });

  return {
    abandon,

    /** Answers a launcher that wants to boot. */
    prepare: (lease: Lease, asked: PrepareAvd, tell: Tell) =>
      begin(lease, tell, place(lease, asked, tell)),

    built: (lease: Lease, drawnWith: string, tell: Tell) =>
      begin(lease, tell, publish(lease, drawnWith, tell)),

    failed: failedBuild,

    /**
     * Compares what a restored emulator draws with to what built its baseline. The facts are taken before a boot, so
     * they can miss a change of the driver. Returns what the user should know.
     */
    confirm: (lease: Lease, { boot, drawnWith }: Ready) =>
      Effect.gen(function* () {
        const { avd } = lease.record;
        if (boot !== 'snapshot' || avd?.source !== 'baseline') return undefined;
        const { renderer } = avd.facts;
        const builtWith = drawnWithOf(renderer);
        if (builtWith === '' || builtWith === drawnWith) return undefined;
        yield* markStale(renderer);
        yield* note('baseline marked stale', lease, { renderer, builtWith, drawnWith });
        return `the baseline was built with another renderer (${builtWith}); the next start rebuilds it`;
      }).pipe(
        Effect.catch(({ reason }) =>
          Effect.as(Effect.logError('baseline not marked stale', reason), undefined),
        ),
      ),

    /** Deletes the AVD that an `android-stop` leaves. */
    stopped: (lease: Lease) =>
      discard(lease, 'stopped').pipe(Effect.tapError((failure) => logKept(lease, failure))),

    /** Refuses to delete the AVD of a lease that still needs it. */
    keep: (lease: Lease, reason: string) => {
      const failure = new AvdUnavailable({ reason });
      return Effect.andThen(logKept(lease, failure), Effect.fail(failure));
    },

    /** Deletes the AVD of a lease whose processes are gone. When it is kept, the next start there deletes it first. */
    end: (lease: Lease, reason: string) =>
      Effect.gen(function* () {
        yield* abandon(lease);
        // An older launcher deletes its own.
        if (lease.record.avd) yield* discard(lease, reason);
      }).pipe(Effect.catch((failure) => logKept(lease, failure))),

    /** Goes on where a daemon that is gone stopped. A build that runs on gets its lock back. */
    recover: (leases: readonly Lease[]) =>
      Effect.gen(function* () {
        yield* sweepStaging;
        for (const lease of leases) {
          const { avd, stage } = lease.record;
          if (stage.name !== 'starting' || avd?.source !== 'building') continue;
          const lock = lockToBuild(lease, avd.facts.renderer, SHORT_WAIT_MS);
          yield* begin(lease, () => Effect.void, Effect.asVoid(lock));
        }
      }),
  };
});
