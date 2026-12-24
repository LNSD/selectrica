import { Cause, Clock, Data, Effect, Exit, Option, Queue, Schema } from 'effect';
import { buildApk, runJourney } from './android-journey.ts';
import {
  just,
  type StepRunner,
  type Summary,
  saveSummary,
  summaryPath,
  timed,
} from './android-pass.ts';
import { runCommand } from './android-process.ts';
import { makeTarget, readTarget, type Target } from './android-target.ts';
import { beginCheck, candidateChanged, recordPass, verificationCandidate } from './verification.ts';
import { GATES, watchSources } from './watch.ts';

const Options = Schema.Struct({
  once: Schema.Boolean,
  recheck: Schema.optionalKey(Schema.Boolean),
  mode: Schema.Literals(['debug', 'release']),
  flow: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]+$/)),
  profile: Schema.Boolean,
  serial: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_.:-]*$/)),
  'keep-target': Schema.Boolean,
});
type Options = typeof Options.Type;
const decodeOptions = Schema.decodeUnknownEffect(Options, { errors: 'all' });

class WatchFailed extends Data.TaggedError('WatchFailed')<{ readonly cause: unknown }> {}

class SourceUnavailable extends Data.TaggedError('SourceUnavailable')<{
  readonly command: string;
}> {}

const source = Effect.gen(function* () {
  const limits = { timeoutMs: 60_000, quiet: true };
  const revision = yield* runCommand('git', ['rev-parse', 'HEAD'], limits);
  if (revision.exitCode !== 0 || !revision.stdout.trim()) {
    return yield* new SourceUnavailable({ command: 'git rev-parse HEAD' });
  }
  const changes = yield* runCommand('git', ['status', '--porcelain'], limits);
  if (changes.exitCode !== 0) return yield* new SourceUnavailable({ command: 'git status' });
  const fingerprint = yield* runCommand('just', ['android-source-fingerprint'], limits);
  if (fingerprint.exitCode !== 0 || !fingerprint.stdout.trim()) {
    return yield* new SourceUnavailable({ command: 'just android-source-fingerprint' });
  }
  return {
    revision: revision.stdout.trim(),
    dirty: changes.stdout.trim() !== '',
    sourceFingerprint: fingerprint.stdout.trim(),
  };
});

function pass(options: Options, target: Target, saves: Queue.Queue<void>) {
  return Effect.gen(function* () {
    const started = yield* Clock.currentTimeMillis;
    const identity = yield* source;
    const summary: Summary = {
      status: 'running',
      startedAt: new Date(started).toISOString(),
      ...(process.env.ANDROID_RUN_ID ? { runId: process.env.ANDROID_RUN_ID } : {}),
      ...identity,
      flow: options.flow,
      mode: options.mode,
      artifacts: {},
      steps: [],
      skipped: ['check-deps (CI only)', 'check-docs (CI only)', 'export (CI only)'],
    };
    if (!options.profile) summary.skipped.push('android-profile (not requested; pass --profile)');
    const file = summaryPath(summary);
    yield* saveSummary(summary);

    const step: StepRunner = (name, run) =>
      Effect.gen(function* () {
        const superseded = (yield* Queue.size(saves)) > 0;
        if (summary.firstFailure || superseded) {
          summary.skipped.push(
            `${name} (${superseded ? 'superseded by a save' : 'an earlier step failed'})`,
          );
          return;
        }
        // android-trial reads the start of the android-target step from this line.
        console.log(`android-loop: ${name}`);
        const before = yield* Clock.currentTimeMillis;
        const result = yield* run;
        const entry: Summary['steps'][number] = {
          step: name,
          outcome: result.outcome ?? (result.exitCode === 0 ? 'passed' : 'failed'),
          exitCode: result.exitCode,
          durationMs: (yield* Clock.currentTimeMillis) - before,
          ...(result.detail ? { detail: result.detail } : {}),
          ...(result.evidence ? { evidence: result.evidence } : {}),
        };
        summary.steps.push(entry);
        if (entry.exitCode !== 0) summary.firstFailure = entry;
        yield* saveSummary(summary);
      });

    const steps = Effect.gen(function* () {
      const candidate = identity.dirty ? undefined : verificationCandidate(options);
      for (const gate of GATES) {
        yield* step(
          gate,
          Effect.gen(function* () {
            const check = beginCheck(candidate, gate);
            if (check.kind === 'reused') {
              return { exitCode: 0, outcome: 'reused' as const, detail: check.detail };
            }
            const result = timed(yield* just([gate], 600_000));
            if (result.exitCode === 0 && !result.outcome && (yield* Queue.size(saves)) === 0)
              recordPass(check);
            return result;
          }),
        );
      }
      if (candidate && (candidate.revision !== identity.revision || candidateChanged(candidate))) {
        yield* step(
          'verify-source',
          Effect.succeed({ exitCode: 1, detail: 'source changed during host checks' }),
        );
      }
      // An unselected worktree boots x86_64. Resolve explicit or existing targets first
      // so a physical device still gets its arm64 build.
      const buildFirst =
        !options.serial &&
        !summary.firstFailure &&
        (yield* readTarget.pipe(
          Effect.map(Option.isNone),
          Effect.catch(() => Effect.succeed(false)),
        ));
      if (buildFirst) yield* step('android-build', buildApk(summary, options.mode));
      yield* step(
        'android-target',
        Effect.gen(function* () {
          const result = yield* target.acquire;
          if (result.target) summary.target = result.target;
          if (buildFirst && result.target?.kind === 'device') {
            return {
              exitCode: 3,
              detail: 'A physical target was selected during the emulator build. Run again.',
            };
          }
          return result;
        }),
      );
      if (!buildFirst) yield* step('android-build', buildApk(summary, options.mode));
      yield* runJourney(summary, options, step);
      return summary.firstFailure?.exitCode ?? 0;
    });

    return yield* steps.pipe(
      Effect.onExit((exit) =>
        Effect.gen(function* () {
          const failed = summary.firstFailure;
          if (Exit.isFailure(exit))
            summary.status = Cause.hasInterruptsOnly(exit.cause) ? 'interrupted' : 'failed';
          else if (failed) summary.status = 'failed';
          else if ((yield* Queue.size(saves)) > 0) summary.status = 'superseded';
          else summary.status = 'passed';
          summary.durationMs = (yield* Clock.currentTimeMillis) - started;
          yield* saveSummary(summary);
          const where = failed
            ? ` at ${failed.step} (${failed.detail ?? `exit ${failed.exitCode}`})`
            : '';
          // android-trial reads the end of the pass from this line.
          console.log(
            `android-loop: ${summary.status}${where} in ${summary.durationMs} ms; summary: ${file}`,
          );
        }),
      ),
    );
  });
}

// A single pending save replaces the current pass at the next step boundary.
// The target lives across passes and is released after the last step has unwound.
export function runAndroidLoop(input: unknown) {
  return Effect.gen(function* () {
    const options = yield* decodeOptions(input);
    const target = yield* makeTarget(options.serial, options['keep-target']);
    const saves = yield* Queue.sliding<void>(1);
    const run = pass(options, target, saves).pipe(
      Effect.catchTag('SourceUnavailable', ({ command }) =>
        Effect.sync(() => {
          console.error(`android-loop: could not identify the source with ${command}`);
          return 1;
        }),
      ),
    );
    if (options.once) return yield* run;

    yield* Effect.acquireRelease(
      Effect.try({
        try: () => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const close = watchSources(() => {
            clearTimeout(timer);
            timer = setTimeout(() => Queue.offerUnsafe(saves, undefined), 250);
          });
          return () => {
            clearTimeout(timer);
            close();
          };
        },
        catch: (cause) => new WatchFailed({ cause }),
      }),
      (close) => Effect.sync(close),
    );

    while (true) {
      yield* run;
      console.log('android-loop: waiting for a save; Ctrl-C stops the loop and its emulator');
      yield* Queue.take(saves);
    }
  }).pipe(
    Effect.scoped,
    Effect.catchTag('SchemaError', (error) =>
      Effect.sync(() => {
        console.error(`android-loop: invalid input: ${error.message}`);
        return 2;
      }),
    ),
  );
}
