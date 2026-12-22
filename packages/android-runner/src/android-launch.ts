#!/usr/bin/env node
// Cold-launches the installed app for android-install and waits until Android has displayed it.
// Android itself stops waiting after about 10 seconds, and an app can still open after that.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Clock, Effect } from 'effect';
import { runCommand } from './android-process.ts';

const DISPLAY_LIMIT_MS = 60_000;
const COMMAND_LIMIT_MS = 10_000;
// Android's own wait. A launch longer than this is reported as slow.
const SLOW_MS = 10_000;
const POLL_MS = 1_000;
// An app that opens and exits within this time counts as crashed.
const SETTLE_MS = 3_000;

type Launch =
  | {
      readonly displayed: true;
      readonly launchMs: number;
      readonly slow: boolean;
      readonly pid: string;
    }
  | { readonly displayed: false; readonly cause: string };

const [serial, appId] = process.argv.slice(2);
if (!serial || !appId) {
  console.error('usage: android-launch.ts <serial> <app id>');
  process.exit(2);
}
const activity = `${appId}/.MainActivity`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const adb = (args: readonly string[], timeoutMs = COMMAND_LIMIT_MS) =>
  runCommand('adb', ['-s', serial, ...args], { timeoutMs, quiet: true });

const ANSWERED = 'answered\n';
/**
 * What a command printed on the device, or undefined when the device did not finish answering. `adb` exits with 1
 * both for a command that failed and for a lost device, so the reply ends with a mark of its own.
 */
const ask = (command: string, timeoutMs?: number) =>
  adb(['shell', `${command}; echo ${ANSWERED.trim()}`], timeoutMs).pipe(
    Effect.map(({ stdout }) =>
      stdout.endsWith(ANSWERED) ? stdout.slice(0, -ANSWERED.length).trim() : undefined,
    ),
  );

interface Events {
  /** The process Android started for this launch. */
  readonly app?: { readonly pid: string; readonly uid: string };
  readonly crash?: string;
  readonly launchMs?: number;
}

const EVENT_TAGS = [
  'am_proc_start',
  'am_crash',
  'am_kill',
  'am_proc_died',
  'wm_activity_launch_time',
];

/** Reads the launch from Android's event log, whose lines are `I/<tag>( <pid>): [<field>,<field>,…]`. */
function parseEvents(log: string): Events {
  let app: Events['app'];
  let crash: string | undefined;
  let launchMs: number | undefined;
  for (const line of log.split('\n')) {
    const [, tag, list] = /^I\/(\w+)\s*\(\s*\d+\): \[(.*)\]/.exec(line) ?? [];
    if (!tag) continue;
    const fields = list.split(',');
    switch (tag) {
      case 'am_proc_start': {
        const [, pid, uid, processName] = fields;
        // An install can start the app in the background just before the launch replaces that process, so the
        // latest start counts. After a crash Android may start the app again, and that must not hide the crash.
        if (processName === appId && !crash) app = { pid, uid };
        break;
      }
      case 'am_crash': {
        const [pid, , , , ...exception] = fields;
        if (pid === app?.pid) crash ??= exception.join(', ');
        break;
      }
      case 'am_kill': {
        const [, pid, , , reason] = fields;
        // `am start -S` stops the copy that ran before this launch.
        const stoppedByLaunch = reason.startsWith(`stop ${appId}`);
        if (pid === app?.pid && !stoppedByLaunch) crash ??= `Android killed it: ${reason}`;
        break;
      }
      case 'am_proc_died': {
        const [, pid] = fields;
        if (pid === app?.pid) crash ??= 'its process exited';
        break;
      }
      case 'wm_activity_launch_time': {
        const [, , component, ms] = fields;
        // A permission the app asks for as it opens covers it, and Android times that dialog instead.
        if (component === activity || component.endsWith('.GrantPermissionsActivity')) {
          launchMs ??= Number(ms);
        }
        break;
      }
    }
  }
  return { app, crash, launchMs };
}

const readEvents = (since: string, timeoutMs?: number) =>
  ask(`logcat -d -b events -v brief -T ${since} -s ${EVENT_TAGS.join(' ')}`, timeoutMs).pipe(
    Effect.map((log) => (log === undefined ? undefined : parseEvents(log))),
  );

/** The first line of React Native's error screen, when that is what the phone shows. */
const readErrorScreen = (timeoutMs: number) =>
  adb(['exec-out', 'uiautomator dump /dev/tty 2>/dev/null'], timeoutMs).pipe(
    Effect.map(({ stdout }) => {
      if (!stdout.includes('id/rn_redbox_stack')) return undefined;
      const message = /rn_redbox_stack.*? text=(["'])(.+?)(?:&#10;.*?)?\1/s.exec(stdout)?.[2];
      return message ?? 'no message';
    }),
  );

const failed = (cause: string): Launch => ({ displayed: false, cause });
const lost = failed('adb stopped answering, so how the launch ended is unknown');

const launch = (since: string, started: number) =>
  Effect.gen(function* () {
    const deadline = started + DISPLAY_LIMIT_MS;
    const timeLeft = Effect.map(Clock.currentTimeMillis, (now) => Math.max(0, deadline - now));
    const neverDisplayed = failed(`never displayed within ${seconds(DISPLAY_LIMIT_MS)}`);

    // -S stops a running copy first, so this is a cold launch of what was just installed. Android's wait starts
    // only once the process runs, so on a busy host the answer can take far longer than 10 seconds.
    const answer = yield* ask(`am start -W -S -n ${activity} 2>&1`, yield* timeLeft);
    // A reply that the deadline cut short says nothing about adb.
    if (answer === undefined) return (yield* timeLeft) === 0 ? neverDisplayed : lost;
    const status = /^Status: (\w+)/m.exec(answer)?.[1];
    if (status !== 'ok' && status !== 'timeout') return failed(`launch refused: ${answer}`);
    const timedOut = status === 'timeout';
    if (timedOut) {
      console.error('android-install: slow launch, Android stopped waiting; still checking');
    }

    let launchMs: number | undefined;
    while (launchMs === undefined) {
      const left = yield* timeLeft;
      if (left === 0) return neverDisplayed;
      const limit = Math.min(left, COMMAND_LIMIT_MS);
      const events = yield* readEvents(since, limit);
      if (!events) return (yield* timeLeft) === 0 ? neverDisplayed : lost;
      if (events.crash) return failed(`crashed: ${events.crash}`);
      launchMs = events.launchMs;
      if (launchMs !== undefined) break;
      // The error screen can cover an app that Android never counts as displayed.
      const message = timedOut ? yield* readErrorScreen(limit) : undefined;
      if (message) return failed(`showing an error screen: ${message}`);
      yield* Effect.sleep(Math.min(POLL_MS, yield* timeLeft));
    }

    yield* Effect.sleep(SETTLE_MS);
    const events = yield* readEvents(since);
    const pid = yield* ask(`pidof ${appId}`);
    if (!events || pid === undefined) return lost;
    const crash = events.crash ?? (pid === '' ? 'its process is gone' : undefined);
    if (crash) return failed(`crashed after it displayed in ${seconds(launchMs)}: ${crash}`);
    return {
      displayed: true,
      launchMs,
      slow: timedOut || launchMs > SLOW_MS,
      pid,
    } satisfies Launch;
  });

// The same masking as android-test's logcat.txt in the justfile. Change both together.
const redact = (log: string) =>
  log
    .replace(/(bearer )[^ ,;"\n]+/gi, '$1<redacted>')
    .replace(
      /((?:authorization|token|password|secret|api[_-]?key|cookie)"?[=: ]+)[^ ,;"\n]+/gi,
      '$1<redacted>',
    );

/** Keeps the screen and the app's own log lines, and returns where. */
const keepEvidence = (since: string) =>
  Effect.gen(function* () {
    const stamp = new Date().toISOString().replace(/[-:.]/g, '');
    const directory = `.android-target/run/launch/${stamp}`;
    mkdirSync(directory, { recursive: true });
    // Through a shell, because runCommand decodes output as text and that corrupts a PNG.
    const capture = 'adb -s "$1" exec-out screencap -p >"$2" || rm -f "$2"';
    yield* runCommand('bash', ['-c', capture, 'bash', serial, `${directory}/screen.png`], {
      timeoutMs: COMMAND_LIMIT_MS,
    });
    const events = yield* readEvents(since);
    if (events?.app) {
      const log = yield* ask(`logcat -d -v threadtime -T ${since} --uid ${events.app.uid}`);
      if (log !== undefined) {
        const lines = log.split('\n').slice(-500).join('\n');
        writeFileSync(`${directory}/logcat.txt`, `${redact(lines)}\n`);
      }
    }
    return directory;
  });

const main = Effect.gen(function* () {
  // The device's clock, so that no event of an earlier launch counts.
  const since = yield* ask('date +%s.%N');
  if (!since) {
    console.error(`android-install: ${serial} did not answer; nothing was launched`);
    return 1;
  }
  const started = yield* Clock.currentTimeMillis;
  const result = yield* launch(since, started);
  if (result.displayed) {
    const slow = result.slow ? ' (slow)' : '';
    console.log(
      `launched ${appId} on ${serial} in ${seconds(result.launchMs)}${slow}, running as pid ${result.pid}`,
    );
    return 0;
  }
  const elapsed = seconds((yield* Clock.currentTimeMillis) - started);
  console.error(`android-install: ${appId} on ${serial} failed after ${elapsed}: ${result.cause}`);
  const evidence = yield* keepEvidence(since);
  console.error(`android-install: what could be kept of the screen and the log is in ${evidence}`);
  return 1;
});

process.exitCode = await Effect.runPromise(main);
