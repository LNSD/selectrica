import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, inject, type TestContext } from 'vitest';
import app from '../../app.json' with { type: 'json' };

/** Package installed by the debug journey. */
export const appId = app.expo.android.package;
const { serial, evidence: root } = inject('device');
// Keep the established journey's evidence paths stable for existing consumers.
const file = basename(expect.getState().testPath ?? 'self-hosted.test.ts', '.test.ts');
/** Directory for this file’s screenshots and measurements. */
export const evidence = file === 'self-hosted' ? root : join(root, file);
mkdirSync(evidence, { recursive: true });

/** Run a host command and return its standard output. */
export const run = (command: string, args: ReadonlyArray<string>, timeout?: number) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    killSignal: 'SIGKILL',
  });
/** Address only the device held by this suite. */
export const adb = (...args: ReadonlyArray<string>) => run('adb', ['-s', serial, ...args], 30_000);
/** Run a trusted shell command on the leased device. */
export const shell = (command: string) => adb('shell', command);

/** What each step and each wait took so far, kept with a failed step's evidence. */
const timings: Array<{ step: string; wait?: string; seconds: number; outcome: string }> = [];
let currentStep = 'setup';
const timed = async <A>(wait: string, body: () => Promise<A>) => {
  const started = Date.now();
  const entry = (outcome: string) =>
    timings.push({ step: currentStep, wait, seconds: (Date.now() - started) / 1000, outcome });
  try {
    const result = await body();
    entry('done');
    return result;
  } catch (error) {
    entry('failed');
    throw error;
  }
};

/** UIAutomator could not read the screen: a device or tooling failure, which says nothing about the app. */
class DeviceFailure extends Error {}

/** How many times in a row a dump may fail before the step fails, and the pause between attempts. */
const dumpAttempts = 3;
const dumpPause = 1000;
/** The last UIAutomator dump, or the dump command's error output; kept with a failed step's evidence. */
let lastDump = '';

/**
 * Reads the screen's view tree. A dump that returns no tree, such as "ERROR: could not get idle state.", is retried
 * `dumpAttempts` times, then fails the step as a device failure that names UIAutomator's own message. A tree that was
 * read is returned whatever it holds, so a missing text stays the caller's, and the app's, result.
 */
export const readTree = async () => {
  const started = Date.now();
  let error = '';
  for (let attempt = 1; ; attempt++) {
    let output: string;
    try {
      output = run('adb', ['-s', serial, 'exec-out', 'uiautomator', 'dump', '/dev/tty'], 30_000);
    } catch (failure) {
      const { stdout, stderr, message } = failure as {
        stdout?: string;
        stderr?: string;
        message: string;
      };
      output = `${stdout ?? ''}${stderr ?? ''}` || message;
    }
    lastDump = output;
    if (output.includes('<hierarchy')) return output;
    error = output.trim() || 'no tree returned';
    if (attempt >= dumpAttempts)
      throw new DeviceFailure(
        `device failure: UIAutomator could not read the screen, ${attempt} attempts in ${((Date.now() - started) / 1000).toFixed(1)}s: ${error}`,
      );
    await sleep(dumpPause);
  }
};

/** Waits until the screen's view tree holds `text`. */
export const waitForText = (text: string, timeoutMs = 60_000) =>
  timed(`text "${text}"`, async () => {
    const until = Date.now() + timeoutMs;
    const escaped = xmlEscape(text);
    while (Date.now() < until) {
      if ((await readTree()).includes(`text="${escaped}"`)) return;
      await sleep(500);
    }
    throw new Error(`"${text}" did not appear within ${timeoutMs / 1000}s`);
  });

/** Waits until the screen's view tree no longer holds `text`. */
export const waitForNoText = (text: string, timeoutMs = 60_000) =>
  timed(`no text "${text}"`, async () => {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (!(await readTree()).includes(`text="${xmlEscape(text)}"`)) return;
      await sleep(500);
    }
    throw new Error(`"${text}" did not go within ${timeoutMs / 1000}s`);
  });

/** Whether the screen dates a list, as it does only while the list is not current. */
export const showsDate = async () => /text="(Saved (?!copies)|· saved )/.test(await readTree());

/** Waits until the screen dates a list, or no longer does. */
export const waitForDate = (shown: boolean, timeoutMs = 60_000) =>
  timed(shown ? 'date' : 'no date', async () => {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if ((await showsDate()) === shown) return;
      await sleep(500);
    }
    throw new Error(`the date did not ${shown ? 'appear' : 'go'} within ${timeoutMs / 1000}s`);
  });

const xmlEscape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\n/g, '&#10;');

/**
 * Closes the on-screen keyboard when it is open, so a tap reaches the screen beneath it rather than a key. Back only
 * closes the keyboard then; with no keyboard it would leave the screen, so it is sent only while one is shown.
 */
const hideKeyboard = async () => {
  if (!shell('dumpsys input_method').includes('mInputShown=true')) return;
  shell('input keyevent KEYCODE_BACK');
  await sleep(500);
};

const quote = (text: string) => xmlEscape(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Taps the first element whose text or content description is `text`, scrolling until it is on the screen. */
export const tap = (text: string, timeoutMs = 60_000) =>
  timed(`tap "${text}"`, () =>
    // The content description first: a field's visible label is a separate element above the box that takes input.
    tapNow(text, [`content-desc="${quote(text)}"`, `text="${quote(text)}"`], timeoutMs),
  );

/** Taps the menu tile named `title`, whatever its state, and not the title of a section that says the same. */
export const tapTile = (title: string, timeoutMs = 60_000) =>
  timed(`tap tile "${title}"`, () =>
    tapNow(title, [`content-desc="${quote(title)}(?:, [^"]*)?"`], timeoutMs),
  );

/** Where the floating bar of the places begins on the screen, in pixels, or nowhere without one. */
export const barTopIn = (tree: string) =>
  Number(/resource-id="places-bar"[^>]*?bounds="\[\d+,(\d+)\]/.exec(tree)?.[1] ?? Infinity);

const tapNow = async (text: string, attributes: ReadonlyArray<string>, timeoutMs: number) => {
  const until = Date.now() + timeoutMs;
  await hideKeyboard();
  const patterns = attributes.map(
    (attribute) =>
      new RegExp(`<node\\b[^>]*?${attribute}[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`),
  );
  while (Date.now() < until) {
    const tree = await readTree();
    const match = patterns.map((pattern) => pattern.exec(tree)).find((found) => found !== null);
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = match?.slice(1).map(Number) ?? [];
    const y = Math.round((y1 + y2) / 2);
    // What reaches under the bar of the places scrolls out first, as the bar would take the tap.
    const barTop = barTopIn(tree);
    if (match && (y < barTop || y1 >= barTop)) {
      shell(`input tap ${Math.round((x1 + x2) / 2)} ${y}`);
      await sleep(500);
      return;
    }
    // A control can sit below the fold: scroll the screen up a little and look again.
    shell('input swipe 540 1600 540 900 300');
    await sleep(500);
  }
  throw new Error(`"${text}" could not be tapped within ${timeoutMs / 1000}s`);
};

/** Opens a `multica://` link in the running app, as another app on the phone does. */
export const openLink = (url: string) =>
  shell(`am start -W -a android.intent.action.VIEW -d '${url}' ${appId}`);

/** Whether the app is the one on the screen. */
export const inFront = () =>
  shell('dumpsys activity activities')
    .split('\n')
    .some((line) => /ResumedActivity/.test(line) && line.includes(appId));

/** Waits for the control named `name`, and returns its middle, where a gesture on it starts. */
export const placeOf = (name: string, timeoutMs = 60_000) =>
  timed(`control "${name}"`, async () => {
    const until = Date.now() + timeoutMs;
    const quoted = xmlEscape(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const control = new RegExp(
      `content-desc="${quoted}"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`,
    );
    while (Date.now() < until) {
      const match = control.exec(await readTree());
      if (match) {
        const [x1, y1, x2, y2] = match.slice(1).map(Number);
        return { x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2) };
      }
      await sleep(500);
    }
    throw new Error(`"${name}" did not appear within ${timeoutMs / 1000}s`);
  });

/** Where the screen draws `text` now: the corners of its box. */
export const boundsOf = async (text: string) => {
  const quoted = xmlEscape(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`text="${quoted}"[^>]*?bounds="([^"]+)"`).exec(await readTree());
  if (!found) throw new Error(`"${text}" is not on the screen`);
  return found[1];
};

/** Types into the focused field, after emptying it. */
export const typeText = async (text: string) => {
  shell('input keycombination 113 29');
  shell('input keyevent 67');
  // The device shell parses this argument even though the host uses execFileSync.
  const quoted = text.replaceAll("'", "'\\''").replaceAll(' ', '%s');
  shell(`input text '${quoted}'`);
  await sleep(500);
};

/** Cold-launches the app where a start opens. */
export const launch = () =>
  shell(`am start -W -S -a android.intent.action.VIEW -d multica:// ${appId}`);

/** The screen as a PNG. The launcher's wallpaper alone, as after a crash, is larger than Node's default buffer. */
const capture = () =>
  execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    maxBuffer: 64 * 1024 * 1024,
    timeout: 30_000,
    killSignal: 'SIGKILL',
  });

/** Keeps the step's screen. */
export const keep = (step: string) => {
  screenshots.push(`${step}.png`);
  writeFileSync(join(evidence, `${step}.png`), capture());
};

/** Whatever of the device's state can still be read; a failure here must not hide the step's own failure. */
const attempt = (read: () => string | Buffer) => {
  try {
    return read();
  } catch (error) {
    return `could not be read: ${(error as Error).message}\n`;
  }
};

/** How a scenario that ran ended. A prerequisite or device failure says nothing about the scenario's own claim. */
export type Outcome =
  'passed' | 'assertion-failed' | 'prerequisite-failed' | 'device-failed' | 'timed-out';
type Result = {
  readonly outcome: Outcome;
  readonly screenshots: ReadonlyArray<string>;
  readonly message?: string;
};
/** The result of each scenario that ran, by its test's name. */
export const results = new Map<string, Result>();
/** The screenshots of the current scenario. */
let screenshots: Array<string> = [];

const kinds = {
  'assertion-failed': 'app',
  'prerequisite-failed': 'prerequisite',
  'device-failed': 'device',
  'timed-out': 'timeout',
} as const;

/**
 * Keeps the first failed step's evidence: the last UIAutomator dump or the dump's error output, the screen, the
 * app's log and the timings so far, and returns the failure's message naming where they are.
 */
const keepFailure = (step: string, outcome: Exclude<Outcome, 'passed'>, error: unknown) => {
  const kind = kinds[outcome];
  const message = (error as Error).message;
  writeFileSync(join(evidence, 'failure-dump.xml'), lastDump);
  const screen = attempt(capture);
  writeFileSync(join(evidence, 'failure-screen.png'), screen);
  if (typeof screen !== 'string') screenshots.push('failure-screen.png');
  results.set(step, { outcome, screenshots: [...screenshots], message });
  writeFileSync(
    join(evidence, 'failure-logcat.txt'),
    attempt(() => {
      const pid = shell(`pidof ${appId} || true`).trim();
      return pid
        ? adb('logcat', '-d', `--pid=${pid}`)
        : `no ${appId} process; the last lines of the log:\n${adb('logcat', '-d', '-t', '1000')}`;
    }),
  );
  writeFileSync(
    join(evidence, 'failure.json'),
    `${JSON.stringify({ step, kind, message, timings }, null, 2)}\n`,
  );
  // The code-test skill's evidence.ts reads `[device failure; evidence:` and `[prerequisite failure; evidence:` as a
  // scenario that was not judged, and any other failure as the app's.
  return `${message}\n[${kind} failure; evidence: ${evidence}]`;
};

/** The step that failed first; every step after it depends on its screen, so it is skipped. */
let failedStep: string | undefined;

/**
 * Runs a step of the journey, unless an earlier one failed, keeping its timing and, if it fails, its evidence.
 * `prepare` brings the app to where the step starts; its failure is a prerequisite failure, not the step's.
 */
export const step =
  (body: () => Promise<void>, prepare?: () => Promise<void>) =>
  async ({ task, skip, onTestFailed }: TestContext) => {
    if (failedStep) skip(`depends on "${failedStep}", which failed`);
    currentStep = task.name;
    lastDump = 'no dump in this step\n';
    screenshots = [];
    // Vitest's timeout abandons the step but does not stop it: the step can still end, as late as in the teardown.
    // Its result is already recorded then, and a late end changes nothing.
    onTestFailed(() => {
      if (results.has(task.name)) return;
      failedStep = task.name;
      keepFailure(task.name, 'timed-out', new Error(`no result within ${task.timeout / 1000}s`));
    });
    let prepared = false;
    try {
      if (prepare) await timed('prerequisites', prepare);
      prepared = true;
      await timed('step', body);
      if (results.has(task.name)) return;
      results.set(task.name, { outcome: 'passed', screenshots });
    } catch (error) {
      if (results.has(task.name)) throw error;
      failedStep = task.name;
      const ran = error instanceof DeviceFailure ? 'device-failed' : 'assertion-failed';
      const failure = new Error(
        keepFailure(task.name, prepared ? ran : 'prerequisite-failed', error),
      );
      // Vitest's JSON results hold the stack and not the message, so the stack names the kind of failure too.
      const { message, stack } = error as Error;
      failure.stack = stack?.replace(message, () => failure.message);
      throw failure;
    } finally {
      writeFileSync(join(evidence, 'timings.json'), JSON.stringify(timings, null, 2));
    }
  };
