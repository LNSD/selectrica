import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Data, Effect, Option, Schema } from 'effect';
import { type Run, runCommand } from './android-process.ts';

const Step = Schema.Struct({
  step: Schema.String,
  outcome: Schema.Literals(['passed', 'failed', 'reused', 'timeout']),
  exitCode: Schema.Number,
  durationMs: Schema.Number,
  detail: Schema.optionalKey(Schema.String),
  evidence: Schema.optionalKey(Schema.String),
});

const TargetRecord = Schema.Struct({
  serial: Schema.String,
  kind: Schema.Literals(['device', 'emulator']),
  ownedByLoop: Schema.Boolean,
});

const Artifacts = Schema.Struct({
  apk: Schema.mutableKey(Schema.optionalKey(Schema.String)),
  buildRecord: Schema.mutableKey(Schema.optionalKey(Schema.String)),
  evidence: Schema.mutableKey(Schema.optionalKey(Schema.String)),
  profile: Schema.mutableKey(Schema.optionalKey(Schema.String)),
});

// The summary is updated after each step so a stalled pass leaves usable evidence.
export const LoopSummary = Schema.Struct({
  status: Schema.mutableKey(
    Schema.Literals(['running', 'passed', 'failed', 'superseded', 'interrupted']),
  ),
  startedAt: Schema.String,
  /** Names the pass and every command in it in the daemon's log. */
  runId: Schema.optionalKey(Schema.String),
  durationMs: Schema.mutableKey(Schema.optionalKey(Schema.Number)),
  revision: Schema.String,
  dirty: Schema.Boolean,
  sourceFingerprint: Schema.String,
  flow: Schema.String,
  mode: Schema.Literals(['debug', 'release']),
  target: Schema.mutableKey(Schema.optionalKey(TargetRecord)),
  artifacts: Artifacts,
  steps: Schema.mutable(Schema.Array(Step)),
  skipped: Schema.mutable(Schema.Array(Schema.String)),
  firstFailure: Schema.mutableKey(Schema.optionalKey(Step)),
});
export type Summary = typeof LoopSummary.Type;
type Outcome = typeof Step.Type.outcome;
const encode = Schema.encodeEffect(Schema.fromJsonString(LoopSummary), { errors: 'all' });

class SummaryWriteFailed extends Data.TaggedError('SummaryWriteFailed')<{
  readonly path: string;
  readonly cause: unknown;
}> {}

const output = '.android-target/loop';
export function summaryPath(summary: Summary) {
  const stamp = summary.startedAt.replace(/[-:.]/g, '');
  return `${output}/${stamp}-${summary.revision.slice(0, 12)}.json`;
}

export function saveSummary(summary: Summary) {
  const path = summaryPath(summary);
  return Effect.gen(function* () {
    const text = yield* encode(summary).pipe(
      Effect.mapError((cause) => new SummaryWriteFailed({ path, cause })),
    );
    yield* Effect.try({
      try: () => {
        mkdirSync(output, { recursive: true });
        // A reader must see either the previous snapshot or the complete new one.
        for (const destination of [path, `${output}/latest.json`]) {
          const temp = `${destination}.${process.pid}.tmp`;
          writeFileSync(temp, `${text}\n`);
          renameSync(temp, destination);
        }
      },
      catch: (cause) => new SummaryWriteFailed({ path, cause }),
    });
  });
}

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(LoopSummary));

/** Closes the summary of a pass whose loop was killed before it could do so. */
export const markInterrupted = (runId: string) =>
  Effect.try(() => readFileSync(`${output}/latest.json`, 'utf8')).pipe(
    Effect.flatMap((text) => {
      const summary = Option.getOrUndefined(decode(text));
      if (summary?.runId !== runId || summary.status !== 'running') return Effect.void;
      return saveSummary({ ...summary, status: 'interrupted' });
    }),
    // No pass has started, or none can be read: there is nothing to close.
    Effect.ignore,
  );

export type StepResult = {
  exitCode: number;
  outcome?: Outcome;
  detail?: string;
  evidence?: string;
};

export type StepRunner = (
  name: string,
  run: Effect.Effect<StepResult>,
) => Effect.Effect<void, SummaryWriteFailed>;

export const just = (args: string[], timeoutMs = 60_000, env?: Record<string, string>) =>
  runCommand('just', args, { timeoutMs, env });

export const timed = (run: Run): StepResult => ({
  exitCode: run.exitCode,
  outcome: run.timedOut ? 'timeout' : undefined,
});
