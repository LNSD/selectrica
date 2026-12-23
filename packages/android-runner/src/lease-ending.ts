// How a lease ends. The host decides: a lease is over only when the processes behind it are gone.
import { existsSync, rmSync } from 'node:fs';
import { constants } from 'node:os';
import { Effect, Metric } from 'effect';
import { clearSlot, freePorts, withSlotsLocked } from './emulator-slots.ts';
import { isRunning, type ProcessId, pressureFields, readText, usageOf } from './host-processes.ts';
import {
  adopt,
  fieldsOf,
  filesOf,
  inWorktree,
  isLive,
  type Lease,
  newStop,
  update,
} from './lease.ts';
import type { LeaseRecord, ReleaseReason } from './lease-store.ts';

/** Signals sent to an emulator before its lease is flagged. Two polite ones, then SIGKILL. */
const STOP_ATTEMPTS = 6;
/** How long a launcher may outlive its lease before the lease is flagged. */
const LAUNCHER_GRACE_MS = 60_000;

const ended = Metric.counter('android_leases_ended_total', { incremental: true });
const stopRetries = Metric.counter('android_daemon_stop_retries_total', { incremental: true });

/** The daemon ended these itself, so no launcher is left to clean up behind them. */
const RECLAIMED: ReadonlySet<ReleaseReason> = new Set([
  'client lost',
  'owner lost',
  'worktree removed',
]);

/** What the end of a lease needs from the one who keeps them all. */
interface Keeper {
  readonly forget: (lease: Lease) => void;
  /** Stops what the daemon does about the lease's AVD. */
  readonly abandonAvd: (lease: Lease) => Effect.Effect<void>;
  /** Deletes the lease's AVD, once no emulator is left to use it. */
  readonly endAvd: (lease: Lease, reason: ReleaseReason) => Effect.Effect<void>;
  /** Whether a run under the lease still lives. */
  readonly inUse: (lease: Lease) => boolean;
  /** How many emulators the host runs, for the log. */
  readonly census: () => Record<string, number>;
}

// The launcher's wrapper around the emulator writes "<pid> <status>" when it ends.
function endingOf({ worktree, emulator }: LeaseRecord) {
  const text = readText(inWorktree(worktree, 'run/emulator.exit'));
  const match = /^(\d+) (\d{1,3})\n$/.exec(text);
  if (!match || Number(match[1]) !== emulator?.pid) return undefined;
  const status = Number(match[2]);
  const signal = Object.entries(constants.signals).find(([, value]) => value === status - 128);
  return signal ? signal[0] : `exit ${status}`;
}

/** Starts to end a lease. `observe` does the rest. */
export const release = (lease: Lease, reason: ReleaseReason) =>
  Effect.gen(function* () {
    if (lease.stop) return;
    yield* update(lease, { stage: { name: 'releasing', reason } });
    lease.stop = newStop();
    yield* Effect.logInfo('lease releasing').pipe(
      Effect.annotateLogs({ ...fieldsOf(lease), reason }),
    );
  });

const end = (lease: Lease, reason: ReleaseReason, { forget, census, endAvd }: Keeper) =>
  Effect.gen(function* () {
    const { record } = lease;
    // The wrapper writes the status just after the emulator is gone.
    if (record.emulator && !endingOf(record)) yield* Effect.sleep('100 millis');
    // While the lease still keeps the worktree from starting another one.
    yield* endAvd(lease, reason);
    const pids = [record.launcher.pid, ...(record.emulator ? [record.emulator.pid] : [])];
    yield* withSlotsLocked(Effect.try(() => clearSlot(record.slot, pids))).pipe(
      // A slot that names a dead process is free all the same.
      Effect.catch(() => Effect.void),
    );
    if (RECLAIMED.has(reason)) {
      freePorts(record.worktree, record.launcher.pid);
      const targetFile = inWorktree(record.worktree, 'target.env');
      const names = `ANDROID_EMULATOR_PID=${record.emulator?.pid}\n`;
      if (readText(targetFile).includes(names)) rmSync(targetFile, { force: true });
    }
    forget(lease);
    yield* Metric.update(Metric.withAttributes(ended, { reason }), 1);
    yield* Effect.logInfo('lease released').pipe(
      Effect.annotateLogs({
        reason,
        heldMs: Date.now() - record.grantedAt,
        ...(record.bootMs === undefined ? {} : { bootMs: record.bootMs }),
        ...(record.emulator
          ? { emulatorPid: record.emulator.pid, ended: endingOf(record) ?? 'unknown' }
          : {}),
        ...lease.usage,
        ...filesOf(record),
        // The log takes only plain values.
        runEvidence: JSON.stringify(record.runEvidence ?? []),
        ...pressureFields(),
        ...census(),
      }),
    );
  });

const flag = (stop: NonNullable<Lease['stop']>, waitsFor: string) =>
  Effect.suspend(() => {
    if (stop.unconfirmed) return Effect.void;
    stop.unconfirmed = true;
    return Effect.logError('release not confirmed; its capacity stays counted').pipe(
      Effect.annotateLogs({ waitsFor, attempts: stop.attempts }),
    );
  });

/** Signals a process that still runs. Checked right before: a PID alone could name another process by now. */
const signal = (target: ProcessId, name: NodeJS.Signals) =>
  Effect.try(() => {
    if (isRunning(target)) process.kill(target.pid, name);
  }).pipe(Effect.ignore);

/** Stops the emulator of a lease that is ending, one signal at a time with growing pauses. */
const stopEmulator = (stop: NonNullable<Lease['stop']>, emulator: ProcessId) =>
  Effect.gen(function* () {
    if (Date.now() < stop.nextAttemptAt) return;
    if (stop.attempts >= STOP_ATTEMPTS) return yield* flag(stop, 'emulator');
    stop.attempts += 1;
    stop.nextAttemptAt = Date.now() + 1000 * 2 ** (stop.attempts - 1);
    const name = stop.attempts <= 2 ? 'SIGTERM' : 'SIGKILL';
    if (stop.attempts > 1) {
      yield* Metric.update(stopRetries, 1);
      yield* Effect.logWarning('retry').pipe(
        Effect.annotateLogs({
          step: 'stop',
          attempt: stop.attempts,
          reason: 'emulator still running',
          signal: name,
        }),
      );
    }
    yield* signal(emulator, name);
  });

/** Compares a lease with the host and takes the next step towards its end, if it has to end. */
export const observe = (lease: Lease, stopRequested: boolean, keeper: Keeper) =>
  Effect.gen(function* () {
    const { stage, worktree, launcher, emulator } = lease.record;
    if (emulator && isLive(lease)) lease.usage = usageOf(emulator) ?? lease.usage;
    switch (stage.name) {
      case 'starting': {
        const ownerLost = stage.owner && !isRunning(stage.owner);
        if (isRunning(stage.client) && !ownerLost) break;
        yield* release(lease, ownerLost ? 'owner lost' : 'client lost');
        // Without this it would boot a second time, or go on waiting for another worktree's baseline.
        yield* signal(launcher, 'SIGTERM');
        break;
      }
      case 'held':
        if (!isLive(lease)) {
          // The runs end first here too: the emulator's port may go to nobody else while they live.
          if (keeper.inUse(lease)) return;
          return yield* end(lease, stopRequested ? 'stopped' : 'emulator exited', keeper);
        }
        if (stage.owner && !isRunning(stage.owner)) yield* release(lease, 'owner lost');
        else if (!existsSync(worktree)) yield* release(lease, 'worktree removed');
        break;
      case 'releasing':
        break;
    }
    const { stop } = lease;
    const now = lease.record.stage;
    if (now.name !== 'releasing' || !stop) return;
    yield* keeper.abandonAvd(lease);
    // The runs end while their emulator still answers.
    if (keeper.inUse(lease)) return;
    yield* adopt(lease);
    if (lease.record.emulator && isLive(lease)) {
      return yield* stopEmulator(stop, lease.record.emulator);
    }
    // A launcher whose client is gone stops at its next step. Until then it could still boot an emulator.
    if (isRunning(launcher)) {
      if (Date.now() - stop.since > LAUNCHER_GRACE_MS) yield* flag(stop, 'launcher');
      return;
    }
    yield* end(lease, now.reason, keeper);
  }).pipe(Effect.annotateLogs(fieldsOf(lease)));
