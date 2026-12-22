// One file per lease, so that a daemon started after a crash knows which emulators are its own.
import { Schema } from 'effect';
import { ProcessId } from './host-processes.ts';
import { makeRecordStore } from './record-store.ts';
import { BaselineFacts, Correlation, Renderer, Uuid } from './runner-protocol.ts';
import { paths } from './runner-state.ts';

/** Why a lease ends. */
const ReleaseReason = Schema.Literals([
  'stopped',
  'cancelled',
  'failed',
  'client lost',
  'owner lost',
  'worktree removed',
  'emulator exited',
]);
export type ReleaseReason = typeof ReleaseReason.Type;

const Emulator = Schema.Struct({ ...ProcessId.fields, serial: Schema.String });

export const LeaseRecord = Schema.Struct({
  ...Correlation.fields,
  leaseId: Uuid,
  slot: Schema.Int,
  grantedAt: Schema.Int,
  /** The launcher that boots the emulator. It holds the slot until the emulator does. */
  launcher: ProcessId,
  emulator: Schema.optionalKey(Emulator),
  /** The AVD the daemon placed in the worktree, or is placing. */
  avd: Schema.optionalKey(
    Schema.Struct({
      facts: BaselineFacts,
      source: Schema.Literals(['placing', 'building', 'baseline', 'new']),
      /** The renderer whose baseline this start could not build. It does not try again. */
      failed: Schema.optionalKey(Schema.Struct({ renderer: Renderer, reason: Schema.String })),
    }),
  ),
  bootMs: Schema.optionalKey(Schema.Int),
  /** Where each run under this lease left its evidence, the latest last. */
  runEvidence: Schema.optionalKey(Schema.Array(Schema.String)),
  stage: Schema.Union([
    /** The command that asked is still starting the emulator, for the owner it will have. */
    Schema.Struct({
      name: Schema.Literal('starting'),
      client: ProcessId,
      owner: Schema.optionalKey(ProcessId),
    }),
    /** The emulator is ready. It belongs to the process named here, or to the worktree when none is. */
    Schema.Struct({ name: Schema.Literal('held'), owner: Schema.optionalKey(ProcessId) }),
    Schema.Struct({ name: Schema.Literal('releasing'), reason: ReleaseReason }),
  ]),
});
export type LeaseRecord = typeof LeaseRecord.Type;

const store = makeRecordStore(paths.leases, LeaseRecord);

export const saveLease = (record: LeaseRecord) => store.save(record.leaseId, record);
export const forgetLease = store.forget;
/** A record that cannot be read is counted, and its emulator shows up as unmanaged. */
export const loadLeases = store.load;
