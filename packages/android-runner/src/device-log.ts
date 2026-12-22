// Reads the app's lines from a device's log. The daemon runs only the fixed ADB commands in this file.
import { execFile, spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option, Schema } from 'effect';
import { readTargetOf } from './android-target.ts';
import type { Located } from './event-log.ts';
import { filesOf } from './lease.ts';
import { type Each, makeLineSplitter, openTail } from './log-tail.ts';
import { redact } from './redact.ts';
import type { EndReason } from './runner-protocol.ts';

const PROBE_TIMEOUT_MS = 10_000;

// android-test keeps the app's trace out of logcat.txt too, and has masked a stored log already.
const TRACE = 'selectrica-trace ';

const AppConfig = Schema.fromJsonString(
  Schema.Struct({
    expo: Schema.Struct({
      android: Schema.Struct({ package: Schema.String.check(Schema.isPattern(/^[\w.]+$/)) }),
    }),
  }),
);
const decodeApp = Schema.decodeUnknownOption(AppConfig, { errors: 'all' });

const appOf = (worktree: string) =>
  Effect.promise(() => readFile(join(worktree, 'app.json'), 'utf8').catch(() => '')).pipe(
    Effect.map(decodeApp),
    Effect.map(Option.map(({ expo }) => expo.android.package)),
  );

/** Keeps the type of a reason, which a generator would widen to a string. */
export const endedBy = (reason: EndReason) => reason;

type Probe = { readonly uid: string; readonly clock: number } | { readonly failed: EndReason };

/** The ID of the app on the device, and the device's own time, which stamps its log. */
const probeApp = (serial: string, app: string) =>
  Effect.callback<Probe>((resume) => {
    const args = ['-s', serial, 'shell', `date +%s && pm list packages -U ${app}`];
    const child = execFile('adb', args, { timeout: PROBE_TIMEOUT_MS }, (error, stdout) => {
      if (error) {
        const failed = error.code === 'ENOENT' ? 'adb-unavailable' : 'device-lost';
        return resume(Effect.succeed({ failed }));
      }
      const [clock, ...packages] = stdout.split(/\r?\n/);
      const line = packages.find((entry) => entry.startsWith(`package:${app} uid:`));
      const uid = /uid:(\d+)/.exec(line ?? '')?.[1];
      resume(
        Effect.succeed(
          uid ? { uid, clock: Number(clock) * 1000 } : { failed: 'app-not-installed' },
        ),
      );
    });
    return Effect.sync(() => child.kill('SIGKILL'));
  });

/** The device a worktree uses now, and the ID its app has there. */
const findApp = (worktree: string, leasedSerial: () => string | undefined) =>
  Effect.gen(function* () {
    const target = yield* readTargetOf(worktree).pipe(
      Effect.catch(() => Effect.succeed(Option.none())),
    );
    const app = yield* appOf(worktree);
    if (Option.isNone(target)) return { failed: endedBy('no-device') };
    if (Option.isNone(app)) return { failed: endedBy('app-not-installed') };
    const { ANDROID_SERIAL: serial, ANDROID_TARGET_KIND: kind } = target.value;
    // The file can outlive its emulator, and by then another worktree's can have the serial.
    if (kind === 'emulator' && serial !== leasedSerial()) return { failed: endedBy('no-device') };
    const probe = yield* probeApp(serial, app.value);
    return 'failed' in probe ? probe : { serial, uid: probe.uid, ahead: probe.clock - Date.now() };
  });

/** Reads the app's lines from the device since the subject began, and on until ADB ends when following. */
export const readDevice = <E>(
  { worktree, from }: Located,
  {
    leasedSerial,
    follow,
    each,
  }: {
    readonly leasedSerial: () => string | undefined;
    readonly follow: boolean;
    readonly each: Each<E>;
  },
) =>
  Effect.gen(function* () {
    let found = yield* findApp(worktree, leasedSerial);
    // A run is often followed before it has booted the device or installed the app.
    while (follow && 'failed' in found && found.failed !== 'adb-unavailable') {
      yield* Effect.sleep('1 second');
      found = yield* findApp(worktree, leasedSerial);
    }
    if ('failed' in found) return found.failed;

    const { serial, uid, ahead } = found;
    const since = ((Date.parse(from) + ahead) / 1000).toFixed(3);
    const args = ['-s', serial, 'logcat', '-v', 'threadtime', '-T', since, '--uid', uid];
    const child = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const started = spawn('adb', follow ? args : [...args, '-d'], {
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        started.on('error', () => {});
        return started;
      }),
      (started) => Effect.sync(() => started.kill('SIGKILL')),
    );
    const exitCode = new Promise((resolve) => child.once('close', resolve));
    const splitter = makeLineSplitter();
    const chunks = child.stdout[Symbol.asyncIterator]();
    while (true) {
      const next = yield* Effect.promise(() => chunks.next());
      if (next.done) break;
      for (const line of splitter.push(next.value)) {
        if (!line.includes(TRACE)) yield* each(redact(line.replace(/\r$/, '')));
      }
    }
    const failed = (yield* Effect.promise(() => exitCode)) !== 0;
    return endedBy(follow || failed ? 'device-lost' : 'complete');
  }).pipe(Effect.scoped);

const RUN_NAME = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z-/;

function startOfRun(name: string) {
  const [, year, month, day, hour, minute, second] = RUN_NAME.exec(name) ?? [];
  return year ? Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`) : Number.NaN;
}

/** Reads the device log that each journey of the subject left as evidence. False when none did. */
export const readEvidence = <E>({ worktree, from, to }: Located, each: Each<E>) =>
  Effect.gen(function* () {
    const root = join(filesOf({ worktree }).evidence, 'tests');
    const names = yield* Effect.promise(() => readdir(root).catch((): string[] => []));
    // The name of a run holds whole seconds.
    const earliest = Math.floor(Date.parse(from) / 1000) * 1000;
    const runs = names.filter((name) => {
      const start = startOfRun(name);
      return start >= earliest && start <= Date.parse(to);
    });
    let kept = false;
    for (const name of runs.sort()) {
      const log = yield* openTail(join(root, name, 'logcat.txt'));
      if (log.inode === undefined) continue;
      kept = true;
      yield* log.once(each);
    }
    return kept;
  }).pipe(Effect.scoped);
