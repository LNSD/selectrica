import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { Context, Effect, Exit, Option, Schema, Tracer } from 'effect';
import {
  openPhases,
  PHASE_FILE,
  type Phase,
  type PhaseSpan,
  phaseTotals,
} from './android-phases.ts';
import { runCommand } from './android-process.ts';
import { readTarget } from './android-target.ts';
import { attach, explain } from './runner-client.ts';
import { eventLog } from './runner-log.ts';
import type { Command, Correlation } from './runner-protocol.ts';

/** The run a command belongs to. android-loop hands it to the commands it starts. */
const RUN_ID = 'ANDROID_RUN_ID';
const isRunId = Schema.is(Schema.String.check(Schema.isUUID(4)));

const FIRST_PHASE: Record<Command, Phase> = {
  start: 'waiting',
  status: 'execution',
  stop: 'cleanup',
  loop: 'execution',
};

const revision = runCommand('git', ['rev-parse', 'HEAD'], { timeoutMs: 5_000, quiet: true }).pipe(
  Effect.map(({ stdout }) => (/^[0-9a-f]{40}$/.test(stdout.trim()) ? stdout.trim() : 'unknown')),
);

const target = readTarget.pipe(
  Effect.map(Option.map(({ ANDROID_SERIAL }) => ANDROID_SERIAL)),
  Effect.catch(() => Effect.succeed(Option.none<string>())),
);

// The launcher has finished by now, so each phase becomes a span with the times it marked.
const recordPhases = (
  parent: Tracer.Span,
  spans: readonly PhaseSpan[],
  fields: Record<string, string | undefined>,
) =>
  Effect.gen(function* () {
    const tracer = yield* Tracer.Tracer;
    for (const { phase, startMs, endMs, detail } of spans) {
      const phaseSpan = tracer.span({
        name: phase,
        parent: Option.some(parent),
        annotations: Context.empty(),
        links: [],
        startTime: BigInt(startMs) * 1_000_000n,
        kind: 'internal',
        root: false,
        sampled: true,
      });
      for (const [key, value] of Object.entries(fields)) phaseSpan.attribute(key, value);
      if (detail) phaseSpan.attribute('detail', detail);
      phaseSpan.end(BigInt(endMs) * 1_000_000n, Exit.void);
    }
  });

/** Runs `launch` as one request of the shared daemon. Without a daemon it runs all the same. */
export async function recordRequest(
  command: Command,
  launch: (env: Record<string, string>) => Promise<number>,
) {
  const requestId = randomUUID();
  const inherited = process.env[RUN_ID];
  const correlation: Correlation = {
    runId: isRunId(inherited) ? inherited : requestId,
    requestId,
    host: hostname(),
    worktree: process.cwd(),
    revision: await Effect.runPromise(revision),
  };
  const fields = { ...correlation, command };

  const request = Effect.gen(function* () {
    const span = yield* Effect.currentSpan;
    const daemon = yield* attach(correlation, command, span).pipe(
      Effect.tap(({ daemonId, daemonPid }) =>
        Effect.logInfo('daemon answered').pipe(Effect.annotateLogs({ daemonId, daemonPid })),
      ),
      Effect.map(Option.some),
      Effect.catch((failure) =>
        Effect.gen(function* () {
          const reason = explain(failure);
          console.error(`android-runner: ${reason}; continuing without it`);
          yield* Effect.logWarning('continuing without the daemon').pipe(
            Effect.annotateLogs({ failure: failure._tag, reason }),
          );
          return Option.none();
        }),
      ),
    );

    const before = yield* target;
    const phases = yield* Effect.acquireRelease(
      Effect.sync(() => openPhases(requestId, FIRST_PHASE[command])),
      ({ close }) => Effect.sync(close),
    );
    const exitCode = yield* Effect.promise(() =>
      launch({ [PHASE_FILE]: phases.file, [RUN_ID]: correlation.runId }),
    );
    const serial = Option.getOrUndefined(Option.orElse(yield* target, () => before));
    const named: { target?: string } = serial ? { target: serial } : {};
    const spans = phases.read(Date.now());
    const totals = phaseTotals(spans);
    yield* recordPhases(span, spans, { ...fields, ...named });
    yield* Effect.annotateCurrentSpan({
      ...named,
      exitCode,
      outcome: exitCode === 0 ? 'passed' : 'failed',
    });
    yield* Effect.logInfo('command ended').pipe(
      Effect.annotateLogs({
        ...named,
        exitCode,
        ...Object.fromEntries(Object.entries(totals).map(([phase, ms]) => [`${phase}Ms`, ms])),
      }),
    );
    if (Option.isNone(daemon)) return;
    yield* daemon.value
      .finish({ exitCode, phases: totals, ...named })
      .pipe(
        Effect.catch((failure) =>
          Effect.logWarning('the daemon did not record the end of the request').pipe(
            Effect.annotateLogs({ failure: failure._tag }),
          ),
        ),
      );
  });

  await Effect.runPromise(
    request.pipe(
      Effect.scoped,
      Effect.withSpan(`android-${command}`, { attributes: fields }),
      Effect.annotateLogs(fields),
      Effect.provide(eventLog('client')),
    ),
  );
}
