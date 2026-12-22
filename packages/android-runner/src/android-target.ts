import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Data, Effect, Option, Schema } from 'effect';
import { runCommand } from './android-process.ts';

const targetFile = '.android-target/target.env';
// Older targets omit the owner. Bash printf %q writes an empty owner as two quotes.
const ownerField = Schema.optionalKey(
  Schema.Union([Schema.Literal("''"), Schema.String.check(Schema.isUUID(4))]),
);
const TargetEnv = Schema.Union([
  Schema.Struct({
    ANDROID_TARGET_KIND: Schema.Literal('emulator'),
    ANDROID_SERIAL: Schema.String.check(Schema.isPattern(/^emulator-[0-9]+$/)),
    ANDROID_TARGET_OWNER: ownerField,
  }),
  Schema.Struct({
    ANDROID_TARGET_KIND: Schema.Literal('device'),
    ANDROID_SERIAL: Schema.String.check(Schema.isPattern(/^(?!emulator-)[\w.:-]+$/)),
    ANDROID_TARGET_OWNER: ownerField,
  }),
]);
type TargetEnv = typeof TargetEnv.Type;
const decodeTarget = Schema.decodeUnknownEffect(TargetEnv, { errors: 'all' });

class TargetReadFailed extends Data.TaggedError('TargetReadFailed')<{ readonly cause: unknown }> {}
class InvalidTarget extends Data.TaggedError('InvalidTarget')<{ readonly cause: unknown }> {}

export const readTarget = Effect.gen(function* () {
  const contents = yield* Effect.tryPromise({
    try: (signal) => readFile(targetFile, { encoding: 'utf8', signal }),
    catch: (cause) => new TargetReadFailed({ cause }),
  });
  const values: Record<string, string> = {};
  for (const line of contents.split('\n')) {
    const match = /^export (ANDROID_SERIAL|ANDROID_TARGET_KIND|ANDROID_TARGET_OWNER)=(.*)$/.exec(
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

// One scope covers the entire watch session. Register cleanup before starting, since
// android-start publishes the target before boot completes and can be interrupted there.
export const makeTarget = (wanted: string, keep: boolean) =>
  Effect.gen(function* () {
    const owner = randomUUID();
    const env = { ANDROID_LOOP_OWNER: owner };
    let ready = false;
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        if (keep && ready) return;
        const current = yield* readTarget;
        if (Option.isNone(current) || current.value.ANDROID_TARGET_OWNER !== owner) return;
        const stopped = yield* runCommand('just', ['android-stop'], { timeoutMs: 45_000, env });
        if (stopped.exitCode !== 0)
          yield* Effect.logError('android-loop: could not stop the owned target');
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
        // The launcher then refuses a target with another renderer than a start would give it now.
        const status = yield* runCommand('just', ['android-status'], {
          timeoutMs: 30_000,
          env: { ANDROID_REUSE: '1' },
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
      const start = yield* runCommand('just', args, {
        timeoutMs: wanted ? 45_000 : 3 * seconds * 1000 + 330_000,
        env,
      });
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
