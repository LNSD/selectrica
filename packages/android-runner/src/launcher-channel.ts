// The launcher asks for its lease over a socket it inherits as file descriptor 3. It sends one line, waits for one
// line, and stops when the other end is gone. So a client that is killed takes its launcher with it.
//
//   The launcher sends                  It is answered
//   acquire <launcher pid>              granted <slot>, once there is a place, or refused <exit code>
//   booting <pid> <serial> <attempt>    ok, or refused <exit code>
//   ready                               ok, or refused <exit code>: the emulator has no lease
//   retry <step> <attempt> <reason…>    ok; <step> is one of RETRIED, <reason> runs to the end of the line
//   released                            ok; android-stop ended this worktree's target
//   end-runs                            ok once no run uses this target, or refused 1; android-stop asks it first
//   device                              granted <fresh|existing> <lease ID, or none for a physical device>, once
//                                       the run has a target and its turn, or refused 1
//   evidence <path>                     ok; the run leaves its files there
//
// Any other line is answered with refused 1. After a refusal the launcher exits with that code or cleans up and
// fails; the reason is already on stderr. `ask` in the justfile is the other end.
import { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { Effect, type Result } from 'effect';
import type { HeldDevice, NoDevice } from './hold-device.ts';
import type { LeaseFailure, makeLeaseClient } from './lease-client.ts';
import type { RunFailure } from './run-client.ts';
import { type DaemonUnavailable, explain } from './runner-client.ts';
import {
  type Command,
  type Holder,
  openLines,
  RETRIED,
  type Retried,
  type RetryCounts,
} from './runner-protocol.ts';

/** What a start exits with when nobody gave up a place within the caller's wait limit. */
export const EXIT_WAIT_LIMIT = 75;
const DEFAULT_WAIT_SECONDS = 1800;

/** android-loop stops and restarts its own deadline at these two lines. */
export const WAITING_LINE = 'android-start: waiting for emulator capacity';
export const GRANTED_LINE = 'android-start: emulator capacity granted';

/** The loop does the same at these two lines of a run that waits for its turn. */
export const TURN_WAITING_LINE = 'waiting for its turn on the host';
export const TURN_LINE = 'has its turn on the host';

/** The process an emulator belongs to once it is ready. android-loop names itself. */
export const LEASE_OWNER_PID = 'ANDROID_LEASE_OWNER_PID';

export function waitLimitMs() {
  const seconds = Number(process.env.ANDROID_WAIT_LIMIT ?? DEFAULT_WAIT_SECONDS);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}

export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const describe = (holders: readonly Holder[]) =>
  holders
    .map(({ worktree, managed, target, pid }) => {
      const what = target ?? (pid === undefined ? 'starting' : `pid ${pid}`);
      return `${worktree} (${what}${managed ? '' : ', unmanaged'})`;
    })
    .join(', ') || 'nobody';

function say(message: string, remedy?: string) {
  console.error(`android-start: ${message}`);
  if (remedy) console.error(`  -> ${remedy}`);
}

function explainLease(failure: LeaseFailure) {
  switch (failure._tag) {
    case 'WaitLimitReached':
      return say(
        `no emulator capacity after waiting ${seconds(failure.waitedMs)}; held by ${describe(failure.holders)}`,
        'retry when one of them is done, or wait longer with ANDROID_WAIT_LIMIT=<seconds>',
      );
    case 'WorktreeOccupied':
      return say(
        `this worktree already has an emulator (pid ${failure.pid ?? 'not known yet'}) that target.env does not name`,
        'run: just android-stop, then start again',
      );
    case 'LeaseLost':
      return say('the daemon no longer knows this lease', 'start again');
    case 'DaemonKeepsDying':
      return say('the daemon died again and again', 'run: just android-diagnostics');
    default:
      return say(
        `cannot get an emulator: ${explain(failure)}`,
        failure._tag === 'IncompatibleDaemon'
          ? 'that daemon exits after 10 minutes without work; retry then'
          : 'run: just android-diagnostics',
      );
  }
}

type LeaseClient = ReturnType<typeof makeLeaseClient>;

const isRetried = (step: string): step is Retried => RETRIED.some((known) => known === step);

export const makeLauncherChannel = (
  lease: Result.Result<LeaseClient, DaemonUnavailable>,
  countRetry: (step: Retried, attempt: number, reason: string) => Effect.Effect<void>,
  device: DeviceVerbs,
) => {
  let released = false;
  // Without a daemon every step that needs a lease fails with why there is none.
  const client = Effect.fromResult(lease);

  const acquire = (launcherPid: number) =>
    Effect.gen(function* () {
      const limit = waitLimitMs();
      if (limit === undefined) {
        say('ANDROID_WAIT_LIMIT must be positive whole seconds');
        return 'refused 1';
      }
      const { acquire: wait } = yield* client;
      const ownerPid = Number(process.env[LEASE_OWNER_PID]);
      const ask = { clientPid: process.pid, launcherPid, ...(ownerPid ? { ownerPid } : {}) };
      let place = 0;
      const { slot, waitedMs } = yield* wait(ask, limit, (news) =>
        Effect.sync(() => {
          if (news.place === place) return;
          place = news.place;
          const reserved = news.reservedFor ? `; ${news.reservedFor} takes a timing` : '';
          console.log(
            `${WAITING_LINE}: place ${place} in line, ${news.limit} allowed; held by ${describe(news.holders)}${reserved}`,
          );
        }),
      );
      if (place > 0) console.log(`${GRANTED_LINE} after ${seconds(waitedMs)}`);
      return `granted ${slot}`;
    });

  const answer = (line: string) =>
    Effect.gen(function* () {
      const [verb, ...rest] = line.split(' ');
      switch (verb) {
        case 'acquire':
          return yield* acquire(Number(rest[0]));
        case 'booting': {
          const [pid, serial, attempt] = rest;
          const { booting } = yield* client;
          yield* booting({ pid: Number(pid), serial, attempt: Number(attempt) });
          return 'ok';
        }
        case 'ready':
          yield* (yield* client).ready;
          return 'ok';
        case 'retry': {
          const [step, attempt, ...reason] = rest;
          if (isRetried(step)) yield* countRetry(step, Number(attempt), reason.join(' '));
          return 'ok';
        }
        case 'device':
          return yield* device.hold.pipe(
            Effect.map(
              ({ fresh, leaseId }) =>
                `granted ${fresh ? 'fresh' : 'existing'} ${leaseId ?? 'none'}`,
            ),
            Effect.catch(({ detail }) =>
              Effect.sync(() => {
                console.error(`android-${device.command}: ${detail}`);
                return 'refused 1';
              }),
            ),
          );
        case 'evidence':
          yield* device.evidence(rest.join(' '));
          return 'ok';
        case 'end-runs':
          return yield* device.endRuns.pipe(
            Effect.as('ok'),
            Effect.catch(() => {
              console.error('android-stop: a run on this target did not end');
              return Effect.succeed('refused 1');
            }),
          );
        case 'released':
          released = true;
          return 'ok';
        default:
          return 'refused 1';
      }
    }).pipe(
      Effect.catch((failure) =>
        Effect.gen(function* () {
          explainLease(failure);
          yield* Effect.logWarning('no lease').pipe(Effect.annotateLogs({ failure: failure._tag }));
          return `refused ${failure._tag === 'WaitLimitReached' ? EXIT_WAIT_LIMIT : 1}`;
        }),
      ),
    );

  return {
    released: () => released,
    /** Answers the launcher until it exits. */
    serve: (channel: Duplex) =>
      Effect.gen(function* () {
        if (!(channel instanceof Socket)) return;
        const { next } = yield* openLines(channel);
        while (true) {
          const reply = yield* Effect.flatMap(next, answer);
          channel.write(`${reply}\n`);
        }
      }).pipe(Effect.catchTag('ConnectionClosed', () => Effect.void)),
  };
};

/** What the channel does for a launcher that uses a device, or takes one away. */
interface DeviceVerbs {
  readonly command: Command;
  readonly hold: Effect.Effect<HeldDevice, NoDevice>;
  readonly evidence: (path: string) => Effect.Effect<void>;
  readonly endRuns: Effect.Effect<void, RunFailure>;
}

export const noRetries = (): Record<Retried, number> => ({
  daemon: 0,
  port: 0,
  boot: 0,
  stop: 0,
  maestro: 0,
});

/** The line `retriesLine` prints, with its list of steps as the one group. android-trial counts retries by it. */
export const RETRIES_LINE = /^android-\w+: \w+ after automatic retries: \d+ \((.*)\)$/gm;

/** The one line that says a command needed more than one try, and for what. */
export function retriesLine(command: string, outcome: string, counts: RetryCounts) {
  const total = RETRIED.reduce((sum, step) => sum + counts[step], 0);
  const steps = RETRIED.filter((step) => counts[step] > 0).map((step) => `${step} ${counts[step]}`);
  if (total === 0) return undefined;
  return `android-${command}: ${outcome} after automatic retries: ${total} (${steps.join(', ')})`;
}
