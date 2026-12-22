// One file per lease, so that a daemon started after a crash knows which emulators are its own.
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Data, Effect, Option, Schema } from 'effect';
import { ProcessId } from './host-processes.ts';
import { Correlation, Uuid } from './runner-protocol.ts';
import { ensurePrivateDir, paths } from './runner-state.ts';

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

export class LeaseNotSaved extends Data.TaggedError('LeaseNotSaved')<{
  readonly file: string;
  readonly cause: unknown;
}> {}

const Emulator = Schema.Struct({ ...ProcessId.fields, serial: Schema.String });

export const LeaseRecord = Schema.Struct({
  ...Correlation.fields,
  leaseId: Uuid,
  slot: Schema.Int,
  grantedAt: Schema.Int,
  /** The launcher that boots the emulator. It holds the slot until the emulator does. */
  launcher: ProcessId,
  emulator: Schema.optionalKey(Emulator),
  bootMs: Schema.optionalKey(Schema.Int),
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

const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(LeaseRecord));
const fileOf = (leaseId: string) => join(paths.leases, `${leaseId}.json`);

export const saveLease = (record: LeaseRecord) => {
  const file = fileOf(record.leaseId);
  return Effect.try({
    try: () => {
      ensurePrivateDir(paths.leases);
      writeFileSync(`${file}.tmp`, `${JSON.stringify(record)}\n`, { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    },
    catch: (cause) => new LeaseNotSaved({ file, cause }),
  });
};

export const forgetLease = (leaseId: string) => rmSync(fileOf(leaseId), { force: true });

/** Every readable record. One that cannot be read is counted, and its emulator shows up as unmanaged. */
export function loadLeases() {
  ensurePrivateDir(paths.leases);
  const files = readdirSync(paths.leases).filter((name) => name.endsWith('.json'));
  const records = files.flatMap((name) =>
    Option.toArray(decodeRecord(readFileSync(join(paths.leases, name), 'utf8'))),
  );
  return { records, unreadable: files.length - records.length };
}
