import { join } from 'node:path';
import { Effect } from 'effect';
import { emulatorProcesses, isRunning, type usageOf } from './host-processes.ts';
import { type LeaseNotSaved, type LeaseRecord, saveLease } from './lease-store.ts';
import { correlationOf } from './runner-protocol.ts';

/** How far the daemon got with stopping what a lease still runs. */
interface Stop {
  readonly since: number;
  attempts: number;
  nextAttemptAt: number;
  /** Set once stopping could not be confirmed. The capacity stays counted as used. */
  unconfirmed: boolean;
}

export interface Lease {
  record: LeaseRecord;
  usage?: ReturnType<typeof usageOf>;
  /** Present while the record's stage is `releasing`. */
  stop?: Stop;
}

export const newStop = (): Stop => ({
  since: Date.now(),
  attempts: 0,
  nextAttemptAt: 0,
  unconfirmed: false,
});

export const toLease = (record: LeaseRecord): Lease =>
  record.stage.name === 'releasing' ? { record, stop: newStop() } : { record };

export const inWorktree = (worktree: string, path: string) =>
  join(worktree, '.android-target', path);

/** Where the emulator's log and the evidence of the worktree's runs are. */
export const filesOf = ({ worktree }: LeaseRecord) => ({
  emulatorLog: inWorktree(worktree, 'logs/emulator.log'),
  evidence: inWorktree(worktree, 'run'),
});

/** What every event about a lease names. */
export const fieldsOf = ({ record }: Lease) => ({
  ...correlationOf(record),
  leaseId: record.leaseId,
  ...(record.emulator ? { target: record.emulator.serial } : {}),
});

export const isLive = ({ record }: Lease) =>
  record.emulator !== undefined && isRunning(record.emulator);

/** Changes a lease on disk, then in memory. When it cannot be saved, neither changes. */
export const update = (lease: Lease, change: Partial<LeaseRecord>) =>
  Effect.gen(function* () {
    const record = { ...lease.record, ...change };
    yield* saveLease(record);
    lease.record = record;
  });

/** Finds the emulator of a lease whose launcher did not get to report it. */
export const adopt = (lease: Lease) =>
  Effect.gen(function* () {
    if (isLive(lease)) return;
    const found = emulatorProcesses().find(({ worktree }) => worktree === lease.record.worktree);
    if (!found) return;
    const { pid, startTicks, port } = found;
    yield* update(lease, { emulator: { pid, startTicks, serial: `emulator-${port}` } });
  });

export const logNotSaved = ({ file, cause }: LeaseNotSaved) =>
  Effect.logError('lease record not saved').pipe(
    Effect.annotateLogs({ file, reason: String(cause) }),
  );
