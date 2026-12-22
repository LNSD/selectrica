import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { Duplex } from 'node:stream';
import {
  Context,
  Effect,
  Exit,
  Fiber,
  FiberSet,
  Option,
  Result,
  Schema,
  Scope,
  Tracer,
} from 'effect';
import { markInterrupted } from './android-pass.ts';
import {
  openPhases,
  PHASE_FILE,
  type Phase,
  type PhaseSpan,
  phaseTotals,
} from './android-phases.ts';
import { runCommand, stopGroup } from './android-process.ts';
import { readTarget } from './android-target.ts';
import { discardAvd } from './avd-copy.ts';
import { LOCK_ROOT } from './emulator-slots.ts';
import { type HeldDevice, holdDevice, NoDevice, watchRun } from './hold-device.ts';
import { makeLauncherChannel, noRetries, retriesLine } from './launcher-channel.ts';
import { makeLeaseClient } from './lease-client.ts';
import { makeRunClient } from './run-client.ts';
import { attach, type Daemon, explain, finish } from './runner-client.ts';
import { eventLog } from './runner-log.ts';
import type { Command, Correlation, Retried } from './runner-protocol.ts';

/** The run a command belongs to. android-loop hands it to the commands it starts. */
const RUN_ID = 'ANDROID_RUN_ID';
const isRunId = Schema.is(Schema.String.check(Schema.isUUID(4)));

const FIRST_PHASE: Record<Command, Phase> = {
  start: 'waiting',
  status: 'execution',
  stop: 'cleanup',
  loop: 'execution',
  test: 'execution',
  'self-hosted': 'execution',
  profile: 'execution',
  trace: 'execution',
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

/** What a request offers to the work it runs. */
export interface RequestTools {
  readonly runId: string;
  readonly requestId: string;
  /** Answers a launcher on its end of the channel. */
  readonly serve: (channel: Duplex) => void;
  /** Gets a device for the process group `group`, until the request ends. */
  readonly hold: (group: number) => Promise<HeldDevice>;
  readonly evidence: (path: string) => Promise<void>;
}

export interface Launch {
  /** Does the command's work, at most once. */
  readonly run: (env: Record<string, string>, tools: RequestTools) => Promise<number>;
  /** The process group of a launcher that has one of its own, once it runs. */
  readonly group?: () => number | undefined;
  /** Whether the launcher cannot do its work without a lease. */
  readonly needsLease: boolean;
}

/** Runs `launch` as one request of the shared daemon. Only an emulator's start depends on the daemon. */
export async function recordRequest(command: Command, launch: Launch) {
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
  const retries = noRetries();

  const countRetry = (step: Retried, attempt: number, reason: string) =>
    Effect.suspend(() => {
      retries[step] += 1;
      return Effect.logWarning('retry').pipe(Effect.annotateLogs({ step, attempt, reason }));
    });
  const daemonRetry = (reason: string) =>
    Effect.suspend(() => countRetry('daemon', retries.daemon + 1, reason));

  const request = Effect.gen(function* () {
    const span = yield* Effect.currentSpan;
    const open = (onRetry: typeof daemonRetry) =>
      attach(correlation, command, span, onRetry).pipe(
        Effect.tap(({ daemonId, daemonPid }) =>
          Effect.logInfo('daemon answered').pipe(Effect.annotateLogs({ daemonId, daemonPid })),
        ),
      );
    const first = yield* Effect.result(open(daemonRetry));
    if (Result.isFailure(first)) {
      const reason = explain(first.failure);
      if (!launch.needsLease) console.error(`android-runner: ${reason}; continuing without it`);
      yield* Effect.logWarning('no daemon').pipe(
        Effect.annotateLogs({ failure: first.failure._tag, reason }),
      );
    }
    // The next connection lives in the scope of the request, like the first. The lease client counts it as one
    // retry, whatever it takes to open.
    const scope = yield* Effect.scope;
    const reconnect = Effect.provideService(
      open(() => Effect.void),
      Scope.Scope,
      scope,
    );
    const lease = Result.map(first, (daemon) => makeLeaseClient(daemon, reconnect, daemonRetry));
    const runs = Result.map(first, (daemon) => makeRunClient(daemon, reconnect, daemonRetry));
    // One connection, and one client that knows what to tell the next daemon: a start has a lease, a run has a turn.
    const current: Effect.Effect<Daemon, { readonly _tag: string }> | undefined =
      command === 'start'
        ? Result.getOrUndefined(lease)?.current
        : Result.getOrUndefined(runs)?.current;

    const before = yield* target;
    const phases = yield* Effect.acquireRelease(
      Effect.sync(() => openPhases(requestId, FIRST_PHASE[command])),
      ({ close }) => Effect.sync(close),
    );
    const env = {
      [PHASE_FILE]: phases.file,
      [RUN_ID]: correlation.runId,
      ANDROID_LOCK_ROOT: LOCK_ROOT,
    };
    // What a run holds, it gives back only after the daemon knows that the run is over.
    const holding = yield* Effect.acquireRelease(Scope.make(), (held, exit) =>
      Scope.close(held, exit),
    );
    const holdFor = holdDevice(command, runs, env, phases.enter);
    const run = yield* FiberSet.makeRuntime<never>();
    let watching: Fiber.Fiber<void> | undefined;
    const hold = (group: number) =>
      Effect.provideService(holdFor(group), Scope.Scope, holding).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            if (Result.isSuccess(runs)) watching = run(watchRun(command, runs.success, group));
          }),
        ),
      );
    const evidence = (path: string) =>
      Result.isSuccess(runs) ? Effect.ignore(runs.success.evidence(path)) : Effect.void;
    const discardOwn = Effect.asVoid(discardAvd(correlation.worktree));
    const channel = makeLauncherChannel(lease, countRetry, {
      command,
      hold: Effect.suspend(() => {
        const group = launch.group?.();
        if (group !== undefined) return hold(group);
        return Effect.fail(
          new NoDevice({ detail: 'only a run in a process group of its own gets a device' }),
        );
      }),
      evidence,
      // Without a daemon no run has a turn that it could end.
      endRuns: Result.isSuccess(runs) ? runs.success.endRuns : Effect.void,
      // The daemon deletes only what a lease placed. A leftover without one is this worktree's own to delete.
      discardAvd: Result.isSuccess(runs)
        ? runs.success.discardAvd.pipe(Effect.catchTag('TargetUnleased', () => discardOwn))
        : discardOwn,
    });
    const runPromise = yield* FiberSet.makeRuntimePromise<never>();
    let answering: Fiber.Fiber<void> | undefined;
    const exitCode = yield* Effect.promise(() =>
      launch.run(
        { ...env, ANDROID_REQUEST_ID: requestId },
        {
          runId: correlation.runId,
          requestId,
          serve: (socket) => {
            answering = run(channel.serve(socket));
          },
          hold: (group) => runPromise(hold(group)),
          evidence: (path) => runPromise(evidence(path)),
        },
      ),
    );
    // What a launcher left behind must not use the device any longer.
    const group = launch.group?.();
    if (group !== undefined) yield* stopGroup(group);
    // A launcher stopped by Ctrl-C leaves its last question open.
    if (answering) yield* Fiber.interrupt(answering);
    // It reads the answers that the report below waits for.
    if (watching) yield* Fiber.interrupt(watching);

    const serial = Option.getOrUndefined(Option.orElse(yield* target, () => before));
    const named: { target?: string } = serial ? { target: serial } : {};
    const spans = phases.read(Date.now());
    const totals = phaseTotals(spans);
    yield* recordPhases(span, spans, { ...fields, ...named });
    const outcome = exitCode === 0 ? 'passed' : 'failed';
    yield* Effect.annotateCurrentSpan({ ...named, exitCode, outcome });

    if (current) {
      yield* current.pipe(
        Effect.flatMap((daemon) =>
          finish(daemon, {
            exitCode,
            phases: totals,
            retries,
            released: channel.released(),
            ...named,
          }),
        ),
        Effect.catch((failure) =>
          Effect.logWarning('the daemon did not record the end of the request').pipe(
            Effect.annotateLogs({ failure: failure._tag }),
          ),
        ),
      );
    }
    if (command === 'loop') yield* markInterrupted(correlation.runId);
    const repeated = retriesLine(command, outcome, retries);
    if (repeated) console.error(repeated);
    yield* Effect.logInfo('command ended').pipe(
      Effect.annotateLogs({
        ...named,
        exitCode,
        ...Object.fromEntries(Object.entries(totals).map(([phase, ms]) => [`${phase}Ms`, ms])),
        ...Object.fromEntries(Object.entries(retries).map(([step, n]) => [`${step}Retries`, n])),
      }),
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
