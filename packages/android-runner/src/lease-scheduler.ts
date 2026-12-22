// The queue for emulators and the leases on them. One fiber decides everything in `pump`, and what it decides from is
// always read from the host: a process that is gone holds nothing, and one that runs counts whoever started it.
import { randomUUID } from 'node:crypto';
import { Effect, Metric, Queue } from 'effect';
import { makeDeviceRuns } from './device-runs.ts';
import { listLocks, slotHolder, withSlotsLocked, writeSlot } from './emulator-slots.ts';
import {
  emulatorProcesses,
  identify,
  isRunning,
  type ProcessId,
  pressureFields,
  usageOf,
  worksIn,
  worktreeOf,
} from './host-processes.ts';
import { adopt, fieldsOf, filesOf, isLive, type Lease, toLease, update } from './lease.ts';
import { makeLeaseAvds } from './lease-avds.ts';
import { observe, release } from './lease-ending.ts';
import { forgetLease, type LeaseRecord, loadLeases, saveLease } from './lease-store.ts';
import { logNotSaved, type RecordNotSaved } from './record-store.ts';
import { EMULATOR_BOOTING } from './runner-log.ts';
import {
  type Acquire,
  type Booting,
  type Correlation,
  correlationOf,
  type Granted,
  type Holder,
  type LeaseState,
  type Occupied,
  PROTOCOL_VERSION,
  type PrepareAvd,
  type Queued,
  type Ready,
} from './runner-protocol.ts';
import type { Settings } from './runner-settings.ts';

const TICK = '1 second';
/** After a crash, how long the queued callers have to come back before anyone is served. */
const REJOIN_MS = 1_000;
/** A loop can run for days. Every run also has an event of its own that names its evidence. */
const EVIDENCE_KEPT = 100;

const queueDepth = Metric.gauge('android_queue_depth');
const leasesActive = Metric.gauge('android_leases_active');
const unmanagedActive = Metric.gauge('android_unmanaged_emulators');
const queueWait = Metric.histogram('android_queue_wait_seconds', {
  boundaries: [1, 5, 15, 60, 300, 900, 1800],
});
const recovered = Metric.counter('android_leases_recovered_total', { incremental: true });

interface Waiting {
  readonly request: Correlation;
  readonly arrivedAt: number;
  readonly client: ProcessId;
  readonly launcher: ProcessId;
  readonly owner?: ProcessId;
  readonly tell: (message: Queued | Granted | Occupied) => Effect.Effect<void>;
  lastTold?: string;
}

/** Whether a process belongs to a lease. While a boot changes emulators, the worktree is what they share. */
const belongs = ({ record }: Lease, pid: number, worktree: string | undefined) =>
  pid === record.emulator?.pid ||
  pid === record.launcher.pid ||
  (record.stage.name !== 'held' && worktree === record.worktree);

const refuse = (failure: RecordNotSaved) => Effect.as(logNotSaved(failure), false);

export const makeScheduler = (
  settings: Settings,
  { afterCrash, onLeaseEnded }: { afterCrash: boolean; onLeaseEnded: Effect.Effect<unknown> },
) =>
  Effect.gen(function* () {
    const wake = yield* Queue.sliding<void>(1);
    const poke = Queue.offer(wake, undefined);
    const waiting: Waiting[] = [];
    const leases = new Map<string, Lease>();
    const stoppingWorktrees = new Set<string>();
    const runs = makeDeviceRuns(poke);
    const avds = yield* makeLeaseAvds;
    const serveFrom = Date.now() + (afterCrash ? REJOIN_MS : 0);

    const leaseOf = (matches: (record: LeaseRecord) => boolean) =>
      [...leases.values()].find(({ record }) => matches(record));

    /** The lease a start boots under, while the launcher it was granted to works in its worktree. */
    const startingLease = (request: Correlation) => {
      const lease = leaseOf(({ requestId }) => requestId === request.requestId);
      if (lease?.record.stage.name !== 'starting') return undefined;
      const { launcher, worktree } = lease.record;
      return isRunning(launcher) && worksIn(launcher, worktree) ? lease : undefined;
    };

    const leave = (requestId: string) => {
      const index = waiting.findIndex(({ request }) => request.requestId === requestId);
      if (index >= 0) waiting.splice(index, 1);
      return index >= 0;
    };

    /** What takes up a place of the limit without a lease. */
    const unmanaged = (): Holder[] => {
      const known = [...leases.values()];
      const found = new Map<number, Holder>();
      for (const { pid, worktree, port } of emulatorProcesses()) {
        if (known.some((lease) => belongs(lease, pid, worktree))) continue;
        found.set(pid, { worktree, managed: false, pid, target: `emulator-${port}` });
      }
      for (const name of listLocks(/^slot-\d+$/)) {
        const pid = slotHolder(Number(name.slice('slot-'.length)))?.pid;
        if (pid === undefined || found.has(pid)) continue;
        const worktree = worktreeOf(pid);
        if (known.some((lease) => belongs(lease, pid, worktree))) continue;
        found.set(pid, { worktree: worktree ?? 'unknown', managed: false, pid });
      }
      return [...found.values()];
    };
    const managed = (): Holder[] =>
      [...leases.values()].map(({ record: { worktree, emulator } }) => ({
        worktree,
        managed: true,
        ...(emulator ? { pid: emulator.pid, target: emulator.serial } : {}),
      }));

    const census = () => ({
      managedEmulators: leases.size,
      unmanagedEmulators: unmanaged().length,
    });

    /** What `observe` needs to end a lease. */
    const keeper = {
      census,
      abandonAvd: avds.abandon,
      endAvd: avds.end,
      inUse: ({ record: { leaseId } }: Lease) => runs.under(leaseId),
      forget: ({ record: { leaseId } }: Lease) => {
        leases.delete(leaseId);
        forgetLease(leaseId);
      },
    };

    const observeAll = Effect.gen(function* () {
      for (const lease of [...leases.values()]) {
        yield* observe(lease, stoppingWorktrees.has(lease.record.worktree), keeper).pipe(
          // The lease stays as it was, and the next round tries again.
          Effect.catchTag('RecordNotSaved', logNotSaved),
        );
        if (!leases.has(lease.record.leaseId)) yield* onLeaseEnded;
      }
    });

    /** Gives the first caller in line a place, if there is one. */
    const grantNext = Effect.gen(function* () {
      const starting = leaseOf(({ stage }) => stage.name === 'starting');
      if (Date.now() < serveFrom || (settings.staggerBoots && starting)) return false;
      const next = waiting.find(
        ({ request }) => !leaseOf(({ worktree }) => worktree === request.worktree),
      );
      const full = () => leases.size + unmanaged().length >= settings.emulatorLimit;
      if (!next || full() || runs.reservedBefore(next.arrivedAt)) return false;

      const granted = yield* withSlotsLocked(
        Effect.gen(function* () {
          // An older launcher may have taken the place, or the caller may have left, before the lock was ours.
          if (!waiting.includes(next) || full()) return undefined;
          const slots = Array.from({ length: settings.emulatorLimit }, (_, index) => index + 1);
          const slot = slots.find(
            (candidate) =>
              !slotHolder(candidate) && !leaseOf((record) => record.slot === candidate),
          );
          if (slot === undefined) return undefined;
          const record: LeaseRecord = {
            ...correlationOf(next.request),
            leaseId: randomUUID(),
            slot,
            grantedAt: Date.now(),
            launcher: next.launcher,
            stage: {
              name: 'starting',
              client: next.client,
              ...(next.owner ? { owner: next.owner } : {}),
            },
          };
          // The record first: after a crash in between, a slot without one would belong to nobody.
          yield* saveLease(record);
          yield* writeSlot(slot, next.launcher.pid).pipe(
            // A record left behind would pass for a lease after a crash, and end the emulator of the real one.
            Effect.tapError(() => Effect.sync(() => forgetLease(record.leaseId))),
          );
          leave(next.request.requestId);
          const lease = toLease(record);
          leases.set(record.leaseId, lease);
          return lease;
        }),
      ).pipe(
        Effect.catchTag('LockBusy', () => Effect.succeed(undefined)),
        // The caller keeps its place in line.
        Effect.catchTag('RecordNotSaved', (failure) => Effect.as(logNotSaved(failure), undefined)),
        Effect.catchTag('SlotNotWritten', ({ file, cause }) =>
          Effect.logError('emulator slot not written').pipe(
            Effect.annotateLogs({ file, reason: String(cause) }),
            Effect.as(undefined),
          ),
        ),
      );
      if (!granted) return false;

      const waitedMs = Math.max(0, Date.now() - next.arrivedAt);
      yield* Metric.update(queueWait, waitedMs / 1000);
      yield* Effect.logInfo('lease granted').pipe(
        Effect.annotateLogs({
          ...fieldsOf(granted),
          slot: granted.record.slot,
          waitedMs,
          queueDepth: waiting.length,
          ...filesOf(granted.record),
          ...pressureFields(),
          ...census(),
        }),
      );
      yield* next.tell(grantOf(granted));
      return true;
    });

    const grantOf = ({ record: { leaseId, slot } }: Lease): Granted => ({
      type: 'granted',
      protocol: PROTOCOL_VERSION,
      leaseId,
      slot,
    });

    const tellPlaces = Effect.gen(function* () {
      if (waiting.length === 0 || Date.now() < serveFrom) return;
      const holders = [...managed(), ...unmanaged()];
      for (const [index, caller] of waiting.entries()) {
        const reservedFor = runs.reservedBefore(caller.arrivedAt);
        const message: Queued = {
          type: 'queued',
          protocol: PROTOCOL_VERSION,
          place: index + 1,
          limit: settings.emulatorLimit,
          holders,
          ...(reservedFor ? { reservedFor } : {}),
        };
        const told = JSON.stringify(message);
        if (told === caller.lastTold) continue;
        caller.lastTold = told;
        yield* caller.tell(message);
      }
    });

    const pump = Effect.gen(function* () {
      yield* observeAll;
      while (yield* grantNext);
      yield* runs.pump({
        serving: Date.now() >= serveFrom,
        booting: [...leases.values()].flatMap(({ record: { stage, worktree } }) =>
          stage.name === 'starting' ? [worktree] : [],
        ),
        leaseOf: (worktree, serial) =>
          [...leases.values()].find(
            (lease) =>
              lease.record.stage.name === 'held' &&
              lease.record.worktree === worktree &&
              lease.record.emulator?.serial === serial &&
              isLive(lease),
          )?.record.leaseId,
      });
      yield* tellPlaces;
      yield* Metric.update(queueDepth, waiting.length);
      yield* Metric.update(leasesActive, leases.size);
      if (busy()) yield* Metric.update(unmanagedActive, unmanaged().length);
    });

    const busy = () => waiting.length + leases.size > 0 || runs.busy();

    /** Takes over what a daemon that is gone had leased. */
    const recover = Effect.gen(function* () {
      const { records, unreadable } = loadLeases();
      if (unreadable > 0) {
        yield* Effect.logWarning('unreadable lease records').pipe(
          Effect.annotateLogs({ unreadable }),
        );
      }
      for (const record of records) {
        const lease = toLease(record);
        leases.set(record.leaseId, lease);
        if (record.stage.name !== 'held') {
          yield* adopt(lease).pipe(Effect.catchTag('RecordNotSaved', logNotSaved));
        }
        yield* Metric.update(recovered, 1);
        yield* Effect.logInfo('lease recovered').pipe(
          Effect.annotateLogs({
            ...fieldsOf(lease),
            stage: record.stage.name,
            emulatorRunning: isLive(lease),
          }),
        );
      }
      yield* avds.recover([...leases.values()]);
    });

    yield* recover;
    yield* runs.recover;
    yield* Effect.forever(
      Effect.gen(function* () {
        yield* pump.pipe(Effect.catchCause((cause) => Effect.logError('scheduling failed', cause)));
        yield* Queue.take(wake).pipe(Effect.timeoutOption(busy() ? TICK : '1 hour'));
      }),
    ).pipe(Effect.forkScoped);

    return {
      busy,
      runs,

      /** Notes where a run leaves its evidence, with the run and with its lease. */
      evidence: (request: Parameters<typeof runs.evidence>[0], path: string) =>
        Effect.gen(function* () {
          const leaseId = yield* runs.evidence(request, path);
          const lease = leaseId === undefined ? undefined : leases.get(leaseId);
          if (!lease) return;
          const known = lease.record.runEvidence ?? [];
          if (known.includes(path)) return;
          yield* update(lease, { runEvidence: [...known, path].slice(-EVIDENCE_KEPT) });
        }).pipe(Effect.catchTag('RecordNotSaved', logNotSaved)),

      /** Which leases there are, without asking the host about them as `state` does. */
      leases: () =>
        [...leases.values()].map((lease) => ({
          ...fieldsOf(lease),
          releasing: lease.record.stage.name === 'releasing',
        })),

      /** Puts a caller in line, or gives it back the lease it already has. False when its processes are not there. */
      acquire: (request: Correlation, asked: Acquire, tell: Waiting['tell']) =>
        Effect.gen(function* () {
          const client = identify(asked.clientPid);
          const launcher = identify(asked.launcherPid);
          const owner = asked.ownerPid === undefined ? undefined : identify(asked.ownerPid);
          if (!client || !launcher || (asked.ownerPid !== undefined && !owner)) return false;
          const own = leaseOf(({ requestId }) => requestId === request.requestId);
          if (own) {
            yield* Effect.logInfo('lease given back to its request').pipe(
              Effect.annotateLogs(fieldsOf(own)),
            );
            yield* tell(grantOf(own));
            return true;
          }
          // An emulator that has just ended is about to give its lease back.
          const holder = [...leases.values()].find(
            (lease) =>
              lease.record.worktree === request.worktree &&
              (lease.record.stage.name === 'starting' ||
                (lease.record.stage.name === 'held' && isLive(lease))),
          );
          const stray = unmanaged().find(({ worktree }) => worktree === request.worktree);
          if (holder || stray) {
            const pid = holder?.record.emulator?.pid ?? stray?.pid;
            yield* tell({
              type: 'occupied',
              protocol: PROTOCOL_VERSION,
              ...(pid === undefined ? {} : { pid }),
            });
            return true;
          }
          const arrivedAt = Date.now() - asked.waitedMs;
          const entry: Waiting = { request, arrivedAt, client, launcher, owner, tell };
          const behind = waiting.findIndex((other) => other.arrivedAt > arrivedAt);
          waiting.splice(behind < 0 ? waiting.length : behind, 0, entry);
          yield* Effect.logInfo('request queued').pipe(
            Effect.annotateLogs({ queueDepth: waiting.length, waitedMs: asked.waitedMs }),
          );
          yield* poke;
          return true;
        }),

      /** Notes which emulator a lease boots. False when that could not be recorded. */
      booting: (request: Correlation, { pid, serial, attempt }: Booting) =>
        Effect.gen(function* () {
          const lease = leaseOf(({ requestId }) => requestId === request.requestId);
          const process = identify(pid);
          if (!lease || !process || worktreeOf(pid) !== request.worktree) {
            // It may have failed already. The launcher notices and boots again.
            yield* Effect.logWarning('reported emulator not found');
            return true;
          }
          yield* update(lease, { emulator: { ...process, serial } });
          yield* Effect.logInfo(EMULATOR_BOOTING).pipe(
            Effect.annotateLogs({ ...fieldsOf(lease), emulatorPid: pid, attempt }),
          );
          return true;
        }).pipe(Effect.catchTag('RecordNotSaved', refuse)),

      /** Places an AVD for the next boot of a start. False when that start has no lease to boot under. */
      prepareAvd: (
        request: Correlation,
        asked: PrepareAvd,
        tell: Parameters<typeof avds.prepare>[2],
      ) =>
        Effect.gen(function* () {
          const lease = startingLease(request);
          if (!lease) return false;
          yield* avds.prepare(lease, asked, tell);
          return true;
        }),

      /** The launcher prepared a baseline and its emulator is gone. */
      baselineBuilt: (
        request: Correlation,
        drawnWith: string,
        tell: Parameters<typeof avds.built>[2],
      ) =>
        Effect.gen(function* () {
          const lease = startingLease(request);
          if (!lease) return false;
          yield* avds.built(lease, drawnWith, tell);
          return true;
        }),

      baselineFailed: (request: Correlation, reason: string) =>
        Effect.gen(function* () {
          const lease = startingLease(request);
          if (!lease) return false;
          yield* avds.failed(lease, reason);
          return true;
        }).pipe(Effect.catchTag('RecordNotSaved', refuse)),

      /**
       * Deletes the AVD that an `android-stop` leaves. Fails while an emulator uses it or a start needs it. False
       * without a lease in that worktree: then there is nothing the daemon may delete.
       */
      discardAvd: ({ worktree }: Correlation) =>
        Effect.gen(function* () {
          const lease = leaseOf((record) => record.worktree === worktree);
          if (!lease) return false;
          if (lease.record.stage.name === 'starting') yield* avds.keep(lease, 'a start needs it');
          if (isLive(lease)) yield* avds.keep(lease, 'its emulator still runs');
          yield* avds.stopped(lease);
          return true;
        }),

      /**
       * The emulator has booted: the lease now belongs to its owner. Undefined when there is no such lease,
       * otherwise what the user should know, if anything.
       */
      ready: (request: Correlation, report: Ready) =>
        Effect.gen(function* () {
          const lease = leaseOf(({ requestId }) => requestId === request.requestId);
          if (!lease || lease.record.stage.name === 'releasing') return undefined;
          yield* adopt(lease);
          const { stage } = lease.record;
          if (!isLive(lease)) return undefined;
          if (stage.name !== 'starting') return stage.name === 'held' ? {} : undefined;
          yield* update(lease, {
            stage: { name: 'held', ...(stage.owner ? { owner: stage.owner } : {}) },
          });
          const { boot, reason, drawnWith } = report;
          const { avd } = lease.record;
          yield* Effect.logInfo('emulator ready').pipe(
            Effect.annotateLogs({
              ...fieldsOf(lease),
              boot,
              ...(avd ? { renderer: avd.facts.renderer } : {}),
              drawnWith,
              ...(reason ? { coldReason: reason } : {}),
            }),
          );
          const note = yield* avds.confirm(lease, report);
          yield* poke;
          return note === undefined ? {} : { note };
        }).pipe(
          Effect.catchTag('RecordNotSaved', (failure) =>
            Effect.as(logNotSaved(failure), undefined),
          ),
        ),

      /** The start ended. One that failed gives back its place in line or its lease. */
      startEnded: (request: Correlation, exitCode: number, bootMs: number) =>
        Effect.gen(function* () {
          leave(request.requestId);
          const lease = leaseOf(({ requestId }) => requestId === request.requestId);
          if (lease) {
            yield* update(lease, { bootMs });
            if (exitCode !== 0) {
              const reason = exitCode === 130 ? 'cancelled' : 'failed';
              yield* release(lease, reason);
            }
          }
        }).pipe(
          // The client of this start exits next, and that alone ends its lease.
          Effect.catchTag('RecordNotSaved', logNotSaved),
          Effect.andThen(poke),
        ),

      /** The connection of a start is gone. A lease it leaves behind goes back when its client is gone too. */
      disconnected: (request: Correlation) =>
        Effect.gen(function* () {
          if (leave(request.requestId)) yield* Effect.logInfo('request left the queue');
          yield* poke;
        }),

      /** Marks a worktree whose `android-stop` runs, so that its emulator's end is no surprise. */
      stopRunning: (worktree: string) =>
        Effect.acquireRelease(
          Effect.sync(() => stoppingWorktrees.add(worktree)),
          () => Effect.sync(() => stoppingWorktrees.delete(worktree)),
        ),

      /** An `android-stop` ended this worktree's target. Whatever is left of its lease goes too. */
      stopEnded: (worktree: string) =>
        Effect.gen(function* () {
          const lease = leaseOf((record) => record.worktree === worktree);
          if (lease) yield* release(lease, 'stopped');
        }).pipe(Effect.catchTag('RecordNotSaved', logNotSaved), Effect.andThen(poke)),

      state: () => ({
        emulatorLimit: settings.emulatorLimit,
        staggerBoots: settings.staggerBoots,
        queue: waiting.map(({ request, arrivedAt }) => ({
          ...correlationOf(request),
          waitedMs: Math.max(0, Date.now() - arrivedAt),
        })),
        leases: [...leases.values()].map((lease): LeaseState => {
          const { record } = lease;
          const { stage, emulator, avd } = record;
          const usage = (emulator && isLive(lease) && usageOf(emulator)) || lease.usage;
          return {
            ...correlationOf(record),
            leaseId: record.leaseId,
            stage: stage.name === 'releasing' ? `releasing (${stage.reason})` : stage.name,
            grantedAt: new Date(record.grantedAt).toISOString(),
            ...(emulator ? { target: emulator.serial, emulatorPid: emulator.pid } : {}),
            ...(stage.name === 'held' && stage.owner ? { ownerPid: stage.owner.pid } : {}),
            ...filesOf(record),
            runEvidence: record.runEvidence ?? [],
            ...(avd ? { avd: `${avd.source} ${avd.facts.renderer}` } : {}),
            ...(record.bootMs === undefined ? {} : { bootMs: record.bootMs }),
            ...usage,
            unconfirmed: lease.stop?.unconfirmed ?? false,
          };
        }),
        runs: runs.state(),
        unmanaged: unmanaged(),
      }),
    };
  });

export type Scheduler = Effect.Success<ReturnType<typeof makeScheduler>>;
