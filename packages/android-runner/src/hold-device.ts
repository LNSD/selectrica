// The one rule for everything that runs on a device: use the worktree's target when it has one and leave it running,
// otherwise lease an emulator for the length of the run. Then wait for the run's turn on the host.
import { Clock, Data, Effect, Option, Result } from 'effect';
import type { Phase } from './android-phases.ts';
import { makeTarget, readTarget } from './android-target.ts';
import type { DaemonKeepsDying } from './daemon-connection.ts';
import { seconds, TURN_LINE, TURN_WAITING_LINE, waitLimitMs } from './launcher-channel.ts';
import type { RunClient, RunFailure } from './run-client.ts';
import { type DaemonUnavailable, explain } from './runner-client.ts';
import type { Command, Waiting } from './runner-protocol.ts';

/** Set by android-loop, which holds the target itself: a run of the loop never gets another one. */
export const TARGET_HELD = 'ANDROID_TARGET_HELD';

/** The commands that measure time and so need the host to themselves. */
const IS_TIMING: Record<Command, boolean> = {
  start: false,
  status: false,
  stop: false,
  loop: false,
  test: false,
  'self-hosted': false,
  profile: true,
  trace: true,
};

export class NoDevice extends Data.TaggedError('NoDevice')<{ readonly detail: string }> {}

export interface HeldDevice {
  readonly serial: string;
  readonly kind: 'emulator' | 'device';
  readonly metroPort?: string;
  /** Booted for this run, so nothing is installed on it yet. */
  readonly fresh: boolean;
  readonly leaseId?: string;
}

const describe = (behind: Waiting['behind']) =>
  behind.map(({ command, worktree }) => `android-${command} in ${worktree}`).join(', ') || 'nobody';

function explainRun(failure: RunFailure | DaemonKeepsDying) {
  switch (failure._tag) {
    case 'NoTurn':
      return `no turn on the host after waiting ${seconds(failure.waitedMs)} behind ${describe(failure.behind)}`;
    case 'TargetUnleased':
      return "this worktree's emulator has no lease; run: just android-stop, then try again";
    case 'DaemonKeepsDying':
      return 'the daemon died again and again; run: just android-diagnostics';
    default:
      return explain(failure);
  }
}

/** Gets this worktree a target if it has none. True when that booted an emulator, which ends with this run. */
const bootedForThisRun = (env: Record<string, string>) =>
  Effect.gen(function* () {
    if (process.env[TARGET_HELD]) return false;
    // Its finalizer stops the emulator again, after the run has ended.
    const target = yield* makeTarget('', false, { env, forOneRun: true });
    const acquired = yield* target.acquire;
    if (!acquired.target) return yield* new NoDevice({ detail: acquired.detail });
    return acquired.target.ownedByLoop;
  });

/**
 * Gets `command` its device and its turn. `group` is the process group that will use the device: the daemon ends it
 * before the device can go to anyone else, and so does `watchRun` when it learns that the lease is gone.
 */
export const holdDevice =
  (
    command: Command,
    runs: Result.Result<RunClient, DaemonUnavailable>,
    env: Record<string, string>,
    enterPhase: (phase: Phase, detail?: string) => void,
  ) =>
  (group: number) =>
    Effect.gen(function* () {
      const since = yield* Clock.currentTimeMillis;
      const limitMs = waitLimitMs();
      if (limitMs === undefined) {
        return yield* new NoDevice({ detail: 'ANDROID_WAIT_LIMIT must be positive whole seconds' });
      }
      const fresh = yield* bootedForThisRun(env);
      const found = yield* readTarget.pipe(Effect.catch(() => Effect.succeed(Option.none())));
      if (Option.isNone(found))
        return yield* new NoDevice({ detail: 'this worktree has no target' });
      const target = found.value;
      const device = {
        serial: target.ANDROID_SERIAL,
        kind: target.ANDROID_TARGET_KIND,
        ...(target.RCT_METRO_PORT ? { metroPort: target.RCT_METRO_PORT } : {}),
        fresh,
      };
      if (Result.isFailure(runs)) {
        const reason = explain(runs.failure);
        // Nobody else is given a physical device, so its run is safe without the daemon, if not undisturbed.
        if (device.kind === 'emulator') return yield* new NoDevice({ detail: reason });
        console.error(`android-${command}: ${reason}; continuing without it`);
        return device satisfies HeldDevice;
      }
      const run = runs.success;
      let told = '';
      const ask = {
        clientPid: process.pid,
        groupPid: group,
        exclusive: IS_TIMING[command],
        serial: device.serial,
      };
      const { leaseId, waitedMs } = yield* run
        .enter(ask, since, limitMs, ({ behind }) =>
          Effect.sync(() => {
            const line = describe(behind);
            if (line === told) return;
            if (told === '') enterPhase('waiting', 'turn');
            told = line;
            console.log(`android-${command}: ${TURN_WAITING_LINE} behind ${line}`);
          }),
        )
        .pipe(Effect.mapError((failure) => new NoDevice({ detail: explainRun(failure) })));
      if (told) console.log(`android-${command}: ${TURN_LINE} after ${seconds(waitedMs)}`);
      enterPhase('execution');

      return { ...device, ...(leaseId ? { leaseId } : {}) } satisfies HeldDevice;
    });

/** Follows a run that has its turn. When its lease turns out to be gone, it ends the run's process group itself. */
export const watchRun = (command: Command, run: RunClient, group: number) =>
  run
    .watch((reason) =>
      Effect.sync(() => console.error(`android-${command}: the daemon ends this run: ${reason}`)),
    )
    .pipe(
      Effect.catchTag('TargetUnleased', () =>
        Effect.sync(() => {
          console.error(`android-${command}: the lease of its target is gone; stopping`);
          process.kill(-group, 'SIGTERM');
        }),
      ),
      Effect.catch((failure) =>
        Effect.logWarning('the run goes on without the daemon').pipe(
          Effect.annotateLogs({ failure: failure._tag }),
        ),
      ),
    );
