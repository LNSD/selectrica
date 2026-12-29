import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Data, Effect, Option, Schema } from 'effect';
import { just, type StepResult, type StepRunner, type Summary, timed } from './android-pass.ts';
import { RUN_GRACE_MS, runCommand } from './android-process.ts';
import { makeDeadline } from './android-target.ts';
import { TARGET_HELD } from './hold-device.ts';
import { flowsOf } from './journey-flows.ts';
import { TURN_LINE, TURN_WAITING_LINE } from './launcher-channel.ts';

const MINUTE = 60_000;
const BUILD_TIMEOUT = 30 * MINUTE;
const PROFILE_TIMEOUT = 10 * MINUTE;
/** Longer than a run's own client and the daemon give it, so that the loop never cuts them short. */
const STOP_GRACE_MS = RUN_GRACE_MS + 10_000;
const APPEARANCE_TIMEOUT = 75_000;
const CATALOGUE_PASSES = ['light', 'dark'];
// The scrolls of one flow can exceed Maestro's usual five minutes on a busy host.
const CATALOGUE_TIMEOUT_S = '600';

interface Options {
  mode: string;
  flow: string;
  profile: boolean;
}

const BuildRecord = Schema.Struct({
  fingerprint: Schema.NonEmptyString,
  builtFrom: Schema.NonEmptyString,
  origin: Schema.Literals(['built', 'reused']),
  abi: Schema.Literals(['x86_64', 'arm64-v8a']),
  apk: Schema.NonEmptyString,
  catalogue: Schema.Boolean,
  trace: Schema.Boolean,
});

const Evidence = Schema.Struct({
  outcome: Schema.Literals([
    'pass',
    'assertion',
    'usage',
    'no-target',
    'stale-build',
    'crash',
    'timeout',
    'missing-tool',
    'infrastructure',
  ]),
});

/** Runs a command on the loop's own target. Waiting for a turn on the host does not count against `workMs`. */
const runOnTarget = (args: string[], workMs: number, env: Record<string, string> = {}) =>
  Effect.gen(function* () {
    const limit = yield* makeDeadline(workMs, { waiting: TURN_WAITING_LINE, granted: TURN_LINE });
    return yield* runCommand('just', args, {
      ...limit,
      graceMs: STOP_GRACE_MS,
      env: { ...env, [TARGET_HELD]: '1' },
    });
  });

class RecordFailure extends Data.TaggedError('RecordFailure')<{
  readonly path: string;
  readonly cause: unknown;
}> {}

// Only an absent file can be a cache miss. An unreadable or malformed file needs a diagnosis.
function readRecord<A>(
  path: string,
  schema: Schema.Decoder<A>,
): Effect.Effect<Option.Option<A>, RecordFailure> {
  const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(schema), { errors: 'all' });
  return Effect.gen(function* () {
    const text = yield* Effect.tryPromise({
      try: (signal) => readFile(path, { encoding: 'utf8', signal }),
      catch: (cause) => new RecordFailure({ path, cause }),
    }).pipe(
      Effect.catch((failure) => {
        if (
          failure.cause instanceof Error &&
          'code' in failure.cause &&
          failure.cause.code === 'ENOENT'
        ) {
          return Effect.succeed(undefined);
        }
        return Effect.fail(failure);
      }),
    );
    if (text === undefined) return Option.none();
    const decoded = yield* decode(text).pipe(
      Effect.mapError((cause) => new RecordFailure({ path, cause })),
    );
    return Option.some(decoded);
  });
}

function recordFailure(failure: RecordFailure): StepResult {
  return { exitCode: 8, detail: `Cannot read ${failure.path}: ${String(failure.cause)}` };
}

export function buildApk(summary: Summary, mode: string): Effect.Effect<StepResult> {
  return Effect.gen(function* () {
    const abi = summary.target?.kind === 'device' ? 'arm64-v8a' : 'x86_64';
    const recordPath = `dist/android/selectrica-${mode}.json`;
    const digest = yield* just(['android-fingerprint', mode, abi], MINUTE);
    const fingerprint = digest.stdout.trim();
    if (digest.exitCode !== 0 || !fingerprint) {
      return {
        exitCode: 1,
        outcome: digest.timedOut ? ('timeout' as const) : undefined,
        detail: 'could not compute the build fingerprint; see above',
      };
    }

    // The loop needs the catalogue entry and trace even when the ordinary build would omit them.
    const cached = yield* readRecord(recordPath, BuildRecord);
    const record = Option.getOrUndefined(cached);
    if (
      record?.fingerprint === fingerprint &&
      record.abi === abi &&
      record.catalogue === true &&
      record.trace === true &&
      existsSync(record.apk)
    ) {
      summary.artifacts.apk = record.apk;
      summary.artifacts.buildRecord = recordPath;
      return { exitCode: 0, outcome: 'reused' as const, detail: `built from ${record.builtFrom}` };
    }

    const result = yield* just(['android-build', mode, abi], BUILD_TIMEOUT, {
      EXPO_PUBLIC_CATALOGUE: '1',
      EXPO_PUBLIC_TRACE: '1',
    });
    if (result.exitCode !== 0) return timed(result);
    const built = yield* readRecord(recordPath, BuildRecord);
    if (Option.isNone(built)) return { exitCode: 8, detail: `Build did not write ${recordPath}` };
    if (built.value.fingerprint !== fingerprint) {
      return { exitCode: 4, detail: `Build fingerprint changed in ${recordPath}` };
    }
    summary.artifacts.apk = built.value.apk;
    summary.artifacts.buildRecord = recordPath;
    if (built.value.origin === 'reused') {
      return {
        exitCode: 0,
        outcome: 'reused' as const,
        detail: `built from ${built.value.builtFrom}`,
      };
    }
    return timed(result);
  }).pipe(Effect.catch((failure) => Effect.succeed(recordFailure(failure))));
}

function journey(
  summary: Summary,
  options: Options,
  appearance?: string,
): Effect.Effect<StepResult> {
  return Effect.gen(function* () {
    const timeout = appearance ? CATALOGUE_TIMEOUT_S : process.env.ANDROID_TEST_TIMEOUT || '300';
    const seconds = Number(timeout);
    if (!Number.isSafeInteger(seconds) || seconds <= 0) {
      return { exitCode: 2, detail: 'ANDROID_TEST_TIMEOUT must be a positive number of seconds' };
    }
    // android-test retries a lost Maestro connection once. Bound installation and evidence too.
    const deadline = 5 * MINUTE + 2 * flowsOf(options.flow).length * seconds * 1000;
    // Node turns delays outside its signed 32-bit timer range into a one-millisecond timer.
    if (deadline > 2_147_483_647) {
      return { exitCode: 2, detail: 'ANDROID_TEST_TIMEOUT exceeds the timer range' };
    }
    const env: Record<string, string> = { ANDROID_TEST_TIMEOUT: String(seconds) };
    if (appearance) env.ANDROID_TEST_PASS = appearance;
    const result = yield* runOnTarget(['android-test', options.flow, options.mode], deadline, env);
    const evidence = /^evidence: (.+)$/m.exec(result.stdout)?.[1];
    if (evidence) summary.artifacts.evidence = evidence;
    if (result.timedOut) {
      return { exitCode: 6, outcome: 'timeout' as const, detail: 'timeout', evidence };
    }
    // A preflight refusal can precede the creation of the evidence directory.
    if (!evidence) {
      if (result.exitCode !== 0) return timed(result);
      return { exitCode: 8, detail: 'android-test passed without evidence' };
    }
    const path = `${evidence}/summary.json`;
    const report = yield* readRecord(path, Evidence);
    if (Option.isNone(report)) return { exitCode: 8, detail: `Missing ${path}`, evidence };
    const { outcome } = report.value;
    if ((outcome === 'pass') !== (result.exitCode === 0)) {
      return {
        exitCode: 8,
        detail: `Journey exit ${result.exitCode} disagrees with ${path}`,
        evidence,
      };
    }
    return {
      exitCode: result.exitCode,
      outcome: outcome === 'timeout' ? ('timeout' as const) : undefined,
      detail: outcome,
      evidence,
    };
  }).pipe(
    Effect.catch((failure) =>
      Effect.succeed({ ...recordFailure(failure), evidence: summary.artifacts.evidence }),
    ),
  );
}

function catalogue(summary: Summary, options: Options, step: StepRunner) {
  return Effect.gen(function* () {
    let attempted = false;
    const passes = Effect.gen(function* () {
      for (const appearance of CATALOGUE_PASSES) {
        yield* step(
          `android-appearance ${appearance}`,
          Effect.gen(function* () {
            // A skipped step leaves the device alone. An interrupted command may have changed it.
            attempted = true;
            return timed(yield* just(['android-appearance', appearance], APPEARANCE_TIMEOUT));
          }),
        );
        yield* step(`android-test catalogue ${appearance}`, journey(summary, options, appearance));
      }
    });
    const restore = Effect.gen(function* () {
      if (!attempted) return;
      const result = yield* just(['android-appearance', 'default'], APPEARANCE_TIMEOUT);
      if (result.exitCode !== 0) {
        summary.skipped.push(
          'android-appearance default (failed: the target keeps its last appearance)',
        );
        console.error('android-loop: could not restore the default appearance on the target');
      }
    });
    yield* Effect.ensuring(passes, restore);
  });
}

export function runJourney(summary: Summary, options: Options, step: StepRunner) {
  return Effect.gen(function* () {
    if (options.flow === 'catalogue') {
      yield* catalogue(summary, options, step);
    } else {
      yield* step(`android-test ${options.flow}`, journey(summary, options));
    }

    if (options.profile) {
      yield* step(
        'android-profile',
        Effect.gen(function* () {
          const result = yield* runOnTarget(['android-profile', options.mode], PROFILE_TIMEOUT);
          const report = /^report: (\S+)/m.exec(result.stdout);
          if (report) summary.artifacts.profile = report[1];
          return timed(result);
        }),
      );
    }
  });
}
