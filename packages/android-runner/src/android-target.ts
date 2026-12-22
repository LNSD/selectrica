import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Data, Deferred, Effect, Option, Schema } from 'effect';
import { runCommand } from './android-process.ts';
import {
  EXIT_WAIT_LIMIT,
  GRANTED_LINE,
  LEASE_OWNER_PID,
  WAITING_LINE,
  waitLimitMs,
} from './launcher-channel.ts';

const targetFile = '.android-target/target.env';
// Older targets omit the owner. Bash printf %q writes an empty owner as two quotes.
const ownerField = Schema.optionalKey(
  Schema.Union([Schema.Literal("''"), Schema.String.check(Schema.isUUID(4))]),
);
const portField = Schema.optionalKey(Schema.String.check(Schema.isPattern(/^\d{1,5}$/)));
const TargetEnv = Schema.Union([
  Schema.Struct({
    ANDROID_TARGET_KIND: Schema.Literal('emulator'),
    ANDROID_SERIAL: Schema.String.check(Schema.isPattern(/^emulator-[0-9]+$/)),
    ANDROID_TARGET_OWNER: ownerField,
    RCT_METRO_PORT: portField,
  }),
  Schema.Struct({
    ANDROID_TARGET_KIND: Schema.Literal('device'),
    ANDROID_SERIAL: Schema.String.check(Schema.isPattern(/^(?!emulator-)[\w.:-]+$/)),
    ANDROID_TARGET_OWNER: ownerField,
    RCT_METRO_PORT: portField,
  }),
]);
type TargetEnv = typeof TargetEnv.Type;
const decodeTarget = Schema.decodeUnknownEffect(TargetEnv, { errors: 'all' });

class TargetReadFailed extends Data.TaggedError('TargetReadFailed')<{ readonly cause: unknown }> {}
class InvalidTarget extends Data.TaggedError('InvalidTarget')<{ readonly cause: unknown }> {}

/** The target of a worktree, by default the one this process runs in. */
export const readTargetOf = (worktree = '.') =>
  Effect.gen(function* () {
    const contents = yield* Effect.tryPromise({
      try: (signal) => readFile(join(worktree, targetFile), { encoding: 'utf8', signal }),
      catch: (cause) => new TargetReadFailed({ cause }),
    });
    const values: Record<string, string> = {};
    for (const line of contents.split('\n')) {
      const match =
        /^export (ANDROID_SERIAL|ANDROID_TARGET_KIND|ANDROID_TARGET_OWNER|RCT_METRO_PORT)=(.*)$/.exec(
          line,
        );
      if (match) values[match[1]] = match[2];
    }
    const target = yield* decodeTarget(values).pipe(
      Effect.mapError((cause) => new InvalidTarget({ cause })),
    );
    return Option.some(target);
  }).pipe(
    Effect.catchTag('TargetReadFailed', (failure) => {
      const cause = failure.cause;
      if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
        return Effect.succeed(Option.none<TargetEnv>());
      }
      return Effect.fail(failure);
    }),
  );
export const readTarget = readTargetOf();

type Acquisition =
  | {
      readonly exitCode: 3;
      readonly detail: string;
      readonly target?: never;
      readonly outcome?: never;
    }
  | {
      readonly exitCode: 0;
      readonly detail: string;
      readonly outcome?: 'reused';
      readonly target: {
        readonly serial: string;
        readonly kind: TargetEnv['ANDROID_TARGET_KIND'];
        readonly ownedByLoop: boolean;
      };
    };

export interface Target {
  readonly acquire: Effect.Effect<Acquisition>;
}

function unavailable(detail: string): Acquisition {
  return { exitCode: 3, detail };
}

function problem(error: TargetReadFailed | InvalidTarget) {
  if (error._tag === 'TargetReadFailed') return `cannot read ${targetFile}; check its permissions`;
  return `invalid ${targetFile}; inspect this worktree's target before restarting it`;
}

/** A minute more than the wait limit, so that android-start reports that limit itself. */
const WAIT_MARGIN_MS = 60_000;

/** Times a command without its wait in line, which has a limit of its own. The time starts anew at the grant. */
export const makeDeadline = (
  workMs: number,
  lines: { readonly waiting: string; readonly granted: string },
) =>
  Effect.gen(function* () {
    const queued = yield* Deferred.make<void>();
    const granted = yield* Deferred.make<void>();
    let output = '';
    return {
      onOutput: (chunk: string) => {
        output += chunk;
        if (output.includes(lines.waiting)) Deferred.doneUnsafe(queued, Effect.void);
        if (output.includes(lines.granted)) Deferred.doneUnsafe(granted, Effect.void);
      },
      deadline: Effect.gen(function* () {
        const inLine = yield* Effect.timeoutOption(Deferred.await(queued), workMs);
        if (Option.isNone(inLine)) return;
        const waitMs = (waitLimitMs() ?? 0) + WAIT_MARGIN_MS;
        const served = yield* Effect.timeoutOption(Deferred.await(granted), waitMs);
        if (Option.isSome(served)) yield* Effect.sleep(workMs);
      }),
    };
  });

// One scope covers the entire watch session. Register cleanup before starting, since
// android-start publishes the target before boot completes and can be interrupted there.
export const makeTarget = (
  wanted: string,
  keep: boolean,
  options: {
    /** Handed to the start and the stop, such as the run they belong to. */
    readonly env?: Record<string, string>;
    /**
     * Set by a run that is not part of a loop. It takes a target with any renderer that ANDROID_GPU does not rule out,
     * and does not print the target's status.
     */
    readonly forOneRun?: boolean;
  } = {},
) =>
  Effect.gen(function* () {
    const owner = randomUUID();
    const env = { ...options.env, ANDROID_LOOP_OWNER: owner };
    let ready = false;
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        if (keep && ready) return;
        const current = yield* readTarget;
        if (Option.isNone(current) || current.value.ANDROID_TARGET_OWNER !== owner) return;
        const stopped = yield* runCommand('just', ['android-stop'], { timeoutMs: 45_000, env });
        if (stopped.exitCode !== 0)
          yield* Effect.logError('could not stop the emulator that this command started');
      }).pipe(Effect.catch((error) => Effect.logError(problem(error)))),
    );

    function acquired(record: TargetEnv, reused: boolean): Acquisition {
      ready = true;
      return {
        exitCode: 0,
        detail: record.ANDROID_SERIAL,
        outcome: reused ? 'reused' : undefined,
        target: {
          serial: record.ANDROID_SERIAL,
          kind: record.ANDROID_TARGET_KIND,
          ownedByLoop: record.ANDROID_TARGET_OWNER === owner,
        },
      };
    }

    const acquire = Effect.gen(function* () {
      const current = yield* readTarget;
      if (Option.isSome(current)) {
        const serial = current.value.ANDROID_SERIAL;
        if (wanted && serial !== wanted)
          return unavailable(`this worktree has ${serial}; run: just android-stop`);
        const status = yield* runCommand('just', ['android-status'], {
          timeoutMs: 30_000,
          quiet: options.forOneRun,
          // With this the launcher refuses a target with another renderer than a start would give it now. A single
          // run takes the target as it is, so that a timing can use one that was started in software.
          env: { ...options.env, ...(options.forOneRun ? {} : { ANDROID_REUSE: '1' }) },
        });
        if (status.exitCode === 0) return acquired(current.value, true);
      }

      // The launcher may boot once to build the baseline AVD, then boots a copy and retries that
      // boot once. Leave time for saving and copying the AVD and for failed-start cleanup.
      const seconds = Number(process.env.ANDROID_BOOT_TIMEOUT ?? 300);
      if (!Number.isSafeInteger(seconds) || seconds < 1) {
        return unavailable('ANDROID_BOOT_TIMEOUT must be positive whole seconds');
      }
      ready = false;
      const args = wanted ? ['android-start', wanted] : ['android-start'];
      const limit = yield* makeDeadline(wanted ? 45_000 : 3 * seconds * 1000 + 330_000, {
        waiting: WAITING_LINE,
        granted: GRANTED_LINE,
      });
      const start = yield* runCommand('just', args, {
        ...limit,
        // An emulator to keep belongs to the worktree. Any other goes back if this loop is killed.
        env: keep ? env : { ...env, [LEASE_OWNER_PID]: String(process.pid) },
      });
      if (start.exitCode === EXIT_WAIT_LIMIT) {
        return unavailable('no emulator capacity within the wait limit; see above');
      }
      if (start.exitCode !== 0) {
        return unavailable(
          start.timedOut ? 'android-start timed out' : 'android-start failed; see above',
        );
      }
      const target = yield* readTarget;
      if (Option.isNone(target) || target.value.ANDROID_TARGET_OWNER !== owner) {
        return unavailable('android-start did not publish the owned target');
      }
      return acquired(target.value, false);
    }).pipe(Effect.catch((error) => Effect.succeed(unavailable(problem(error)))));
    return { acquire } satisfies Target;
  });
