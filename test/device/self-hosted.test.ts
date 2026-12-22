// The app against a disposable self-hosted Multica server, on this worktree's Android emulator: setup and sign-in with
// a pasted token, the sign-in prompt after a refused credential, the workspace list end to end (prd-003 SC-002, the
// self-hosted half), `GET /api/config` from a default build (adr-004 DEF-003), the request states, each read from the
// screen, and the frame timing of a scroll through a long workspace list, report-only. Started by hand with
// `just android-self-hosted`; it needs the Android shell, a booted emulator (`just android-start`), a debug build of
// this source (`just android-build debug`) and Podman. Each check leaves its evidence in a new directory under
// .android-target/run/self-hosted/: the screen, the server's config reply and the scroll's frames.json. The first step
// that fails also leaves failure-* files there, the steps after it are skipped, and a screen UIAutomator cannot read is
// reported as a device failure, never as text that did not appear.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Effect, Layer, Option, type Redacted } from 'effect';
import { FetchHttpClient } from 'effect/http';
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest';
import app from '../../app.json' with { type: 'json' };
import releases from '../../multica-releases.json' with { type: 'json' };

import { noAgents, refreshAgentsName, staleTitle } from '../../src/app/agents/messages';

import { failureMessage, refreshingText } from '../../src/app/request-state/messages';
import { notAToken, promptIntro } from '../../src/app/sign-in/messages';
import { closeLabel, noWorkspace, switchText } from '../../src/app/workspace/messages';

import { readCapabilities } from '../../src/client/capabilities';
import { Credential } from '../../src/client/credential';
import { clientServices } from '../../src/client/test-transport';
import {
  type BoundServer,
  get,
  makeToken,
  makeWorkspace,
  signInAccount,
  startServer,
} from '../bounds/server';

const setupTimeout = 600_000;
const stepTimeout = 180_000;
const appId = app.expo.android.package;
const serverProblem = failureMessage({ kind: 'server-problem', nextStep: 'try-again' });

/** This worktree's target, from `.android-target/target.env`, which the recipe sources. */
const target = process.env as Record<string, string>;
const serial = target.ANDROID_SERIAL;
const metroPort = target.RCT_METRO_PORT;

const run = (command: string, args: ReadonlyArray<string>, timeout?: number) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    killSignal: 'SIGKILL',
  });
const adb = (...args: ReadonlyArray<string>) => run('adb', ['-s', serial, ...args], 30_000);
const shell = (command: string) => adb('shell', command);

const evidence = join(
  target.ANDROID_RUN_DIR,
  'self-hosted',
  new Date().toISOString().replace(/[-:]|\.\d+/g, ''),
);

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
const readTree = async () => {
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
const waitForText = (text: string, timeoutMs = 60_000) =>
  timed(`text "${text}"`, async () => {
    const until = Date.now() + timeoutMs;
    const escaped = xmlEscape(text);
    while (Date.now() < until) {
      if ((await readTree()).includes(`text="${escaped}"`)) return;
      await sleep(500);
    }
    throw new Error(`"${text}" did not appear within ${timeoutMs / 1000}s`);
  });

const xmlEscape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/**
 * Closes the on-screen keyboard when it is open, so a tap reaches the screen beneath it rather than a key. Back only
 * closes the keyboard then; with no keyboard it would leave the screen, so it is sent only while one is shown.
 */
const hideKeyboard = async () => {
  if (!shell('dumpsys input_method').includes('mInputShown=true')) return;
  shell('input keyevent KEYCODE_BACK');
  await sleep(500);
};

/** Taps the first element whose text or content description is `text`, scrolling until it is on the screen. */
const tap = (text: string, timeoutMs = 60_000) =>
  timed(`tap "${text}"`, () => tapNow(text, timeoutMs));
const tapNow = async (text: string, timeoutMs: number) => {
  const until = Date.now() + timeoutMs;
  await hideKeyboard();
  const quoted = xmlEscape(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The content description first: a field's visible label is a separate element above the box that takes input.
  const patterns = ['content-desc', 'text'].map(
    (attribute) =>
      new RegExp(
        `<node\\b[^>]*?${attribute}="${quoted}"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`,
      ),
  );
  while (Date.now() < until) {
    const tree = await readTree();
    const match = patterns.map((pattern) => pattern.exec(tree)).find((found) => found !== null);
    if (match) {
      const [x1, y1, x2, y2] = match.slice(1).map(Number);
      shell(`input tap ${Math.round((x1 + x2) / 2)} ${Math.round((y1 + y2) / 2)}`);
      await sleep(500);
      return;
    }
    // A control can sit below the fold: scroll the screen up a little and look again.
    shell('input swipe 540 1600 540 900 300');
    await sleep(500);
  }
  throw new Error(`"${text}" could not be tapped within ${timeoutMs / 1000}s`);
};

/** Types into the focused field, after emptying it. */
const typeText = async (text: string) => {
  shell('input keycombination 113 29');
  shell('input keyevent 67');
  shell(`input text '${text}'`);
  await sleep(500);
};

/** Cold-launches the app where a start opens. */
const launch = () =>
  shell(`am start -W -S -a android.intent.action.VIEW -d selectrica:// ${appId}`);

/** Keeps the step's screen. */
const keep = (step: string) => {
  writeFileSync(
    join(evidence, `${step}.png`),
    execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
      timeout: 30_000,
      killSignal: 'SIGKILL',
    }),
  );
};

/** Whatever of the device's state can still be read; a failure here must not hide the step's own failure. */
const attempt = (read: () => string | Buffer) => {
  try {
    return read();
  } catch (error) {
    return `could not be read: ${(error as Error).message}\n`;
  }
};

/**
 * Keeps the first failed step's evidence: the last UIAutomator dump or the dump's error output, the screen, the
 * app's log and the timings so far, and returns the failure's message naming where they are.
 */
const keepFailure = (step: string, error: unknown) => {
  const kind = error instanceof DeviceFailure ? 'device' : 'app';
  writeFileSync(join(evidence, 'failure-dump.xml'), lastDump);
  writeFileSync(
    join(evidence, 'failure-screen.png'),
    attempt(() =>
      execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
        timeout: 30_000,
        killSignal: 'SIGKILL',
      }),
    ),
  );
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
    `${JSON.stringify({ step, kind, message: (error as Error).message, timings }, null, 2)}\n`,
  );
  return `${(error as Error).message}\n[${kind} failure; evidence: ${evidence}]`;
};

/** The step that failed first; every step after it depends on its screen, so it is skipped. */
let failedStep: string | undefined;

/** Runs a step of the journey, unless an earlier one failed, keeping its timing and, if it fails, its evidence. */
const step =
  (body: () => Promise<void>) =>
  async ({ task, skip }: TestContext) => {
    if (failedStep) skip(`depends on "${failedStep}", which failed`);
    currentStep = task.name;
    lastDump = 'no dump in this step\n';
    try {
      await timed('step', body);
    } catch (error) {
      failedStep = task.name;
      const failure = new Error(keepFailure(task.name, error));
      failure.stack = (error as Error).stack;
      throw failure;
    }
  };

/** The platform's refresh gesture, a pull down from the top of the list. */
const pullToRefresh = () => {
  const [width, height] = (/(\d+)x(\d+)/.exec(shell('wm size')) ?? []).slice(1).map(Number);
  shell(
    `input swipe ${width / 2} ${Math.round(height * 0.3)} ${width / 2} ${Math.round(height * 0.8)} 600`,
  );
};

/** Writes one of the app's shared preferences files, through the debug build's `run-as`. */
const writeAppPreferences = (entries: string) => {
  const file = join(evidence, 'preferences.xml');
  writeFileSync(
    file,
    `<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n${entries}</map>\n`,
  );
  adb('push', file, '/data/local/tmp/selectrica-preferences.xml');
  shell(
    `run-as ${appId} sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/selectrica-preferences.xml shared_prefs/${appId}_preferences.xml'`,
  );
  shell('rm /data/local/tmp/selectrica-preferences.xml');
  rmSync(file);
};

/**
 * The device's animation scales, 0 for the length of the run: the tree cannot be read while something moves
 * (uiautomator finds no idle state). The busy ring turns whatever the scales, so Metro serves the app with
 * EXPO_PUBLIC_STILL_BUSY_RING=1, which holds it still while the run reads the loading and refreshing states.
 */
const animationScales = [
  'window_animation_scale',
  'transition_animation_scale',
  'animator_duration_scale',
];
const setAnimationScales = (scale: string) => {
  for (const setting of animationScales) shell(`settings put global ${setting} ${scale}`);
};

// The checks are the steps of one journey on one app session, in file order: each starts from the screen the step
// before it left. Run the file whole; a step run alone with `-t` fails.
describe('the app against a self-hosted server', () => {
  const release = releases.upper;
  const workspaceName = 'Device check workspace';
  let metro: ChildProcess | undefined;
  let server: BoundServer | undefined;
  let signIn: string;
  let token: string;
  let serverAddress: string;

  /** Runs `step` with the backend frozen, so the app's request waits unanswered, and thaws it after. */
  const whilePaused = async <A>(step: () => Promise<A>) => {
    if (!server) throw new Error('no server');
    await server.pause();
    try {
      return await step();
    } finally {
      await server.resume();
    }
  };

  beforeAll(async () => {
    mkdirSync(evidence, { recursive: true });

    server = await startServer(release);
    // A fresh test account and its mul_ token (adr-006 decision 23); neither is stored.
    signIn = await signInAccount(server, 'device');
    token = await makeToken(server.url, 'device check', {}, signIn);

    // The device's localhost to this machine's server and Metro.
    const serverPort = new URL(server.url).port;
    adb('reverse', `tcp:${serverPort}`, `tcp:${serverPort}`);
    adb('reverse', 'tcp:8081', `tcp:${metroPort}`);

    serverAddress = `http://localhost:${serverPort}`;
    // The app is bundled by Metro; the person names the server in setup and signs in with the token.
    metro = spawn('pnpm', ['exec', 'expo', 'start', '--port', metroPort, '--clear'], {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, CI: '1', EXPO_PUBLIC_STILL_BUSY_RING: '1' },
    });
    for (let tries = 0; ; tries++) {
      const status = await fetch(`http://localhost:${metroPort}/status`).then(
        (response) => response.text(),
        () => '',
      );
      if (status.includes('packager-status:running')) break;
      if (tries > 120) throw new Error('Metro did not start');
      await sleep(1000);
    }
    // Bundles once before any timed step, so the first launch does not wait on the bundler.
    await fetch(`http://localhost:${metroPort}/index.bundle?platform=android&dev=true`);

    // The debug build of this source, which loads its JavaScript from Metro.
    run('just', ['_android-install', serial, 'debug']);
    // Android asks the debug build for local network access on its first launch; the dialog would cover the app.
    shell(
      `pm clear-permission-flags ${appId} android.permission.ACCESS_LOCAL_NETWORK user-set user-fixed`,
    );
    shell(`pm grant ${appId} android.permission.ACCESS_LOCAL_NETWORK`);
    // A fresh install's state: no server and no sign-in from an earlier run.
    shell(`pm clear ${appId}`);
    shell(`pm grant ${appId} android.permission.ACCESS_LOCAL_NETWORK`);
    writeAppPreferences('    <string name="debug_http_host">localhost:8081</string>\n');
    setAnimationScales('0');
  }, setupTimeout);

  afterAll(async () => {
    if (serial) {
      try {
        setAnimationScales('1');
        adb('reverse', '--remove-all');
      } catch {}
    }
    if (metro?.pid) process.kill(-metro.pid);
    await server?.stop();
    console.log(`evidence: ${evidence}`);
  }, setupTimeout);

  it(
    'connects in setup and refuses a token without its prefix',
    step(async () => {
      launch();
      await tap('Self-hosted, A server you or your team run');
      await tap('Server address');
      await typeText(serverAddress);
      await tap('Continue without encryption');
      await waitForText(`Sign in to ${serverAddress}`);
      keep('sign-in');
      await tap('Use a personal access token instead');
      await tap('Personal access token');
      await typeText('not-a-token');
      await tap('Sign in');
      await waitForText(notAToken.what);
      keep('token-refused-locally');
    }),
    stepTimeout,
  );

  it(
    'signs in with a pasted token',
    step(async () => {
      await tap('Personal access token');
      await typeText(token);
      await tap('Sign in');
      await waitForText(noWorkspace.title);
      keep('signed-in');
    }),
    stepTimeout,
  );

  it(
    'offers sign-in when the server refuses the credential, and returns to the screen',
    step(async () => {
      if (!server) throw new Error('no server');
      launch();
      await waitForText(noWorkspace.title);
      // The token is withdrawn on the server, as from the web app; the next refresh is refused.
      const tokens = (await get(server.url, '/api/tokens', signIn)) as Array<{ id: string }>;
      for (const { id } of tokens)
        await fetch(`${server.url}/api/tokens/${id}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${signIn}` },
        });
      pullToRefresh();
      await waitForText(promptIntro);
      keep('prompt');
      token = await makeToken(server.url, 'device check again', {}, signIn);
      await tap('Use a personal access token instead');
      await tap('Personal access token');
      await typeText(token);
      await tap('Sign in');
      await waitForText(noWorkspace.title);
      keep('signed-in-again');
    }),
    stepTimeout,
  );

  it(
    'reads GET /api/config from the default build (DEF-003)',
    step(async () => {
      if (!server) throw new Error('no server');
      const reply = await fetch(`${server.url}/api/config`);
      const body = await reply.text();
      writeFileSync(
        join(evidence, 'config.json'),
        `${JSON.stringify(JSON.parse(body), null, 2)}\n`,
      );
      expect(reply.status).toBe(200);
      const none = Layer.succeed(Credential, {
        current: Effect.succeed(Option.none<Redacted.Redacted>()),
      });
      const capabilities = await Effect.runPromise(
        Effect.provide(
          readCapabilities,
          clientServices(FetchHttpClient.layer, {
            url: server.url,
            credential: none,
            os: 'android',
          }),
        ),
      );
      writeFileSync(
        join(evidence, 'capabilities.json'),
        `${JSON.stringify({ serverVersion: Option.getOrNull(capabilities.serverVersion), supports: capabilities.supports }, null, 2)}\n`,
      );
      expect(Option.getOrNull(capabilities.serverVersion)).toBe(release.tag);
      // A default build declares every capability the app reads (DEF-003).
      expect(Object.values(capabilities.supports).every(Boolean)).toBe(true);
    }),
  );

  it(
    'reopens on the dated list while the server has not answered',
    step(async () => {
      await whilePaused(async () => {
        launch();
        await waitForText(noWorkspace.title);
        keep('reopened-dated');
      });
    }),
    stepTimeout,
  );

  it(
    'tells an account with no workspace how to get access (SC-002)',
    step(async () => {
      await waitForText(noWorkspace.title);
      keep('empty');
    }),
    stepTimeout,
  );

  it(
    'shows the workspace list end to end, with its refresh (SC-002, SC-007)',
    step(async () => {
      if (!server) throw new Error('no server');
      await makeWorkspace(server.url, workspaceName, 'device', signIn);
      // The new workspace proves the refresh completed even on a fast connection.
      await tap(noWorkspace.checkAgain);
      await waitForText(workspaceName);
      keep('list');
    }),
    stepTimeout,
  );

  it(
    "shows the chosen workspace's agents, here none, with their own refresh (prd-007)",
    step(async () => {
      await waitForText(noAgents.title);
      keep('agents-empty');
      await whilePaused(async () => {
        await tap(refreshAgentsName);
        await waitForText(refreshingText);
        keep('agents-refreshing');
      });
      await waitForText(noAgents.title);
    }),
    setupTimeout,
  );

  it(
    'names the workspace with its slug when another shares its name, and switches in one tap',
    step(async () => {
      if (!server) throw new Error('no server');
      await makeWorkspace(server.url, workspaceName, 'second', signIn);
      const listed = (await get(server.url, '/api/workspaces', signIn)) as Array<{
        name: string;
        slug: string;
      }>;
      const second = listed.find(({ slug }) => slug.startsWith('second-'));
      const first = listed.find((workspace) => workspace !== second);
      if (!first || !second) throw new Error('two workspaces expected');
      pullToRefresh();
      await waitForText(first.slug);
      keep('bar');
      await tap(switchText);
      await waitForText(closeLabel);
      keep('switcher');
      await tap(`${workspaceName}, ${second.slug}`);
      await waitForText(second.slug);
      keep('switched');
    }),
    setupTimeout,
  );

  it(
    'reports the frame timing of a scripted scroll through a long workspace list, report-only',
    step(async () => {
      if (!server) throw new Error('no server');
      for (let index = 1; index <= 40; index++)
        await makeWorkspace(server.url, `Scroll workspace ${index}`, 'scroll', signIn);
      pullToRefresh();
      await waitForText(workspaceName);
      await tap(switchText);
      await waitForText(closeLabel);
      const [width, height] = (/(\d+)x(\d+)/.exec(shell('wm size')) ?? []).slice(1).map(Number);
      const [top, bottom] = [Math.round(height * 0.3), Math.round(height * 0.8)];
      // Counts only the frames of the scroll: five flings down the list, then five back up.
      shell(`dumpsys gfxinfo ${appId} reset`);
      for (const [from, to] of [...Array(5).fill([bottom, top]), ...Array(5).fill([top, bottom])]) {
        shell(`input swipe ${width / 2} ${from} ${width / 2} ${to} 250`);
        await sleep(700);
      }
      const stats = shell(`dumpsys gfxinfo ${appId}`);
      const count = (label: string) => {
        const match = new RegExp(`${label}: (\\d+)`).exec(stats);
        return match ? Number(match[1]) : null;
      };
      // Frozen as Android vitals counts it: a frame that took 700 ms or more, from the frame-time histogram.
      const frozen = () => {
        const histogram = /^HISTOGRAM: (.*)$/m.exec(stats);
        if (!histogram) return null;
        return [...histogram[1].matchAll(/(\d+)ms=(\d+)/g)]
          .filter(([, ms]) => Number(ms) >= 700)
          .reduce((sum, [, , frames]) => sum + Number(frames), 0);
      };
      // A debug build on the emulator, bundled by Metro: a diagnostic, never a measurement of the app's speed.
      const frames = {
        workload:
          'workspace list in the switcher, 40 more workspaces than earlier steps made, 5 flings down and 5 up (input swipe, 250 ms)',
        kind: 'diagnostic',
        target: target.ANDROID_TARGET_KIND,
        mode: 'debug',
        totalFrames: count('Total frames rendered'),
        slowFrames: count('Janky frames'),
        frozenFrames: frozen(),
      };
      writeFileSync(join(evidence, 'frames.json'), `${JSON.stringify(frames, null, 2)}\n`);
      writeFileSync(join(evidence, 'frames-gfxinfo.txt'), stats);
      console.log(
        `frames (diagnostic): ${frames.totalFrames} rendered, ${frames.slowFrames} slow, ${frames.frozenFrames} frozen`,
      );
      keep('scrolled');
      await tap(closeLabel);
      await waitForText(workspaceName);
    }),
    setupTimeout,
  );

  it(
    'reports a failed refresh of both lists once, keeping the agents (SC-007)',
    step(async () => {
      await server?.stopDatabase();
      pullToRefresh();
      // One notice and one try again on the workspace screen; the list's own failure is on the switcher.
      await waitForText(staleTitle);
      await waitForText(workspaceName);
      const tree = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
      // The button carries its name once; its label inside is a text node of the same control.
      expect(tree.match(/content-desc="Try again"/g) ?? []).toHaveLength(1);
      keep('agents-stale');
      await tap(switchText);
      await waitForText(serverProblem.what);
      keep('switcher-failure');
    }),
    stepTimeout,
  );
});
