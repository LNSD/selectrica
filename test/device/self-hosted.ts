import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, inject, type RunnerTestCase, type RunnerTestSuite } from 'vitest';
import releases from '../../multica-releases.json' with { type: 'json' };
import { noAgents } from '../../src/app/agents/messages';
import { noWorkspace } from '../../src/app/workspace/messages';
import {
  type BoundServer,
  get,
  makeToken,
  makeWorkspace,
  setLogo,
  signInAccount,
  startServer,
} from '../bounds/server';
import {
  adb,
  appId,
  evidence,
  launch,
  pullToRefresh,
  results,
  run,
  shell,
  step,
  tap,
  typeText,
  waitForText,
} from './screen';

/** Allow server startup and first bundle on a cold machine. */
export const setupTimeout = 600_000;
/** Default budget for a scenario: its prerequisites, when it runs alone, its interaction and its assertions. */
export const stepTimeout = 300_000;
const { serial, metroPort } = inject('device');

const testsOf = (suite: Readonly<RunnerTestSuite>): ReadonlyArray<RunnerTestCase> =>
  suite.tasks.flatMap((task) => (task.type === 'suite' ? testsOf(task) : [task]));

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

/** Open the disposable server on a fresh install and wait for its sign-in screen. */
export const openSignIn = async (serverAddress: string) => {
  launch();
  await tap('Self-hosted, A server you or your team run');
  await tap('Server address');
  await typeText(serverAddress);
  await tap('Continue without encryption');
  await waitForText(`Sign in to\n${serverAddress}`);
};

/** Replaces what the token form holds with `token`, and sends it. */
export const signInWithToken = async (token: string) => {
  await tap('Personal access token');
  await typeText(token);
  await tap('Sign in');
};

export const workspaceName = 'Device check workspace';

/** The app's own files, through the debug build's `run-as`: those under `folder` for which `test`, a `find` test, holds. */
const appFiles = (folder: string, test: string) =>
  shell(`run-as ${appId} sh -c 'find ${folder} -type f ${test} 2>/dev/null; true'`)
    .split('\n')
    .filter((line) => line !== '');
/** The image files the app holds for workspace logos. */
export const logoImages = () => appFiles('files/logos-1', '-name image');
/** Every file of the app, its caches included, that holds `text`. */
export const filesHolding = (text: string) =>
  appFiles('.', `-exec grep -qF "${text}" {} \\; -print`);

/** The content of each of the app's files, its caches included, as a digest by its path. */
export const digests = () =>
  new Map(
    shell(`run-as ${appId} sh -c 'find . -type f -exec md5sum {} + 2>/dev/null; true'`)
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [digest = '', path = ''] = line.split(/\s+\.\//, 2);
        return [path, digest] as const;
      }),
  );

/** Waits until the app holds one logo, in another file than `earlier`, and returns the file. */
const heldLogo = async (earlier?: string) => {
  for (const until = Date.now() + 60_000; Date.now() < until; await sleep(500)) {
    const [image, ...others] = logoImages();
    if (image !== undefined && image !== earlier && others.length === 0) return image;
  }
  throw new Error('the app holds no new logo within 60s');
};

/**
 * Gives the first workspace a logo of one colour on the server and refreshes the app until it holds the image. Returns
 * its file and the last part of the address it was served at, which nothing else on the phone holds.
 */
export const loadLogo = async (
  { server, signIn }: Pick<Session, 'server' | 'signIn'>,
  color: readonly [red: number, green: number, blue: number],
  earlier?: string,
) => {
  const listed = (await get(server.url, '/api/workspaces', signIn)) as Array<{
    id: string;
    slug: string;
  }>;
  const workspace = listed.find(({ slug }) => slug.startsWith('device-'));
  if (workspace === undefined) throw new Error('no workspace to give a logo');
  const address = await setLogo(server.url, workspace.id, color, signIn);
  pullToRefresh();
  return { image: await heldLogo(earlier), name: address.split('/').at(-1) ?? address };
};

type Session = {
  readonly server: BoundServer;
  readonly serverAddress: string;
  readonly signIn: string;
  readonly token: string;
  readonly whilePaused: (body: () => Promise<void>) => Promise<void>;
};

/**
 * Where a scenario can start, in the order the journey passes them, and how to get to each from the one before it.
 * They wait only for the screen to be ready; what it must show is the claim of the scenario that covers it.
 */
const places = [
  {
    name: 'token-form',
    reach: async ({ serverAddress }: Session) => {
      await openSignIn(serverAddress);
      await tap('Access token');
    },
  },
  {
    name: 'signed-in',
    reach: async ({ token }: Session) => {
      await signInWithToken(token);
      await waitForText(noWorkspace.title);
    },
  },
  {
    name: 'workspace',
    reach: async ({ server, signIn }: Session) => {
      await makeWorkspace(server.url, workspaceName, 'device', signIn);
      await tap(noWorkspace.checkAgain);
      await waitForText(workspaceName);
      await waitForText(noAgents.title);
    },
  },
  {
    name: 'logo',
    reach: async (session: Session) => {
      await loadLogo(session, [0, 120, 90]);
    },
  },
] as const;
type Place = (typeof places)[number]['name'];

/** `needs` is where the scenario starts, `leaves` where it ends when that is further on. */
type Route = { readonly needs?: Place; readonly leaves?: Place };
type Body = (session: Session) => Promise<void>;

/** Register once per journey. Vitest owns the lease, and these hooks own the server and Metro. */
export const selfHosted = () => {
  let session: Session;
  let metro: ChildProcess | undefined;
  let server: BoundServer | undefined;
  let setup: 'passed' | 'failed' = 'failed';
  let selected = new Set<string>();
  /** How many of `places` the app has passed, 0 on a fresh install. */
  let reached = 0;
  const placeIndex = (name: Place) => places.findIndex((place) => place.name === name) + 1;
  /** Does what the scenarios before this one would have done to the app, and nothing when they ran. */
  const reach = async (name: Place) => {
    while (reached < placeIndex(name)) {
      await places[reached].reach(session);
      reached++;
    }
  };

  /** Runs `step` with the backend frozen, so the app's request waits unanswered, and thaws it after. */
  const whilePaused = async (body: () => Promise<void>) => {
    if (!server) throw new Error('no server');
    await server.pause();
    try {
      await body();
    } finally {
      await server.resume();
    }
  };

  // biome-ignore lint/correctness/noEmptyPattern: Vitest reads the fixtures a hook uses from this pattern.
  beforeAll(async ({}, suite) => {
    selected = new Set(
      testsOf(suite)
        .filter(({ mode }) => mode === 'run')
        .map(({ name }) => name),
    );
    server = await startServer(releases.upper);
    // A fresh test account and its mul_ token (adr-006 decision 23); neither is stored.
    const signIn = await signInAccount(server, 'device');
    const token = await makeToken(server.url, 'device check', {}, signIn);

    // The device's localhost to this machine's server and Metro.
    const serverPort = new URL(server.url).port;
    adb('reverse', `tcp:${serverPort}`, `tcp:${serverPort}`);
    adb('reverse', 'tcp:8081', `tcp:${metroPort}`);

    const serverAddress = `http://localhost:${serverPort}`;
    // The app is bundled by Metro; the person names the server in setup and signs in with the token.
    // In this run's process group, which ends with the lease even when no teardown runs. `pnpm exec` would leave it.
    metro = spawn('node_modules/.bin/expo', ['start', '--port', metroPort, '--clear'], {
      stdio: 'ignore',
      env: { ...process.env, CI: '1', RCT_METRO_PORT: metroPort, EXPO_PUBLIC_STILL_BUSY_RING: '1' },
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
    session = { server, serverAddress, signIn, token, whilePaused };
    setup = 'passed';
  }, setupTimeout);

  const stopMetro = async () => {
    // The next file uses the same port. Its readiness check must not see the old Metro.
    if (!metro || metro.exitCode !== null || metro.signalCode !== null) return;
    const child = metro;
    const exited = once(child, 'exit');
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    try {
      child.kill();
      await exited;
    } finally {
      clearTimeout(force);
    }
  };

  /** Writes what each scenario of the file came to. Only a run of all of them can stand for the journey. */
  const record = (suite: Readonly<RunnerTestSuite>, teardown: Record<string, string>) => {
    const scenarios = testsOf(suite).map(({ name, result }) => {
      const [, id = null, title = name] = /^([a-z0-9-]+): (.*)$/.exec(name) ?? [];
      const ran = results.get(name);
      if (ran) return { id, title, seconds: (result?.duration ?? 0) / 1000, ...ran };
      const reason = !selected.has(name)
        ? 'not selected'
        : setup === 'failed'
          ? 'the setup failed'
          : 'an earlier scenario failed';
      return { id, title, outcome: 'skipped' as const, reason };
    });
    const run = selected.size === scenarios.length ? 'full' : 'partial';
    writeFileSync(
      join(evidence, 'scenarios.json'),
      `${JSON.stringify({ run, selected: selected.size, setup, scenarios, teardown }, null, 2)}\n`,
    );
  };

  // biome-ignore lint/correctness/noEmptyPattern: Vitest reads the fixtures a hook uses from this pattern.
  afterAll(async ({}, suite) => {
    const teardown: Record<string, string> = {};
    const failures: Array<unknown> = [];
    const undo = async (part: string, body: () => unknown) => {
      try {
        await body();
        teardown[part] = 'done';
      } catch (error) {
        teardown[part] = `failed: ${(error as Error).message}`;
        failures.push(error);
      }
    };
    await undo('animations', () => setAnimationScales('1'));
    await undo('ports', () => adb('reverse', '--remove-all'));
    await undo('metro', stopMetro);
    await undo('server', () => server?.stop());
    record(suite, teardown);
    if (failures.length > 0) throw new AggregateError(failures, 'the teardown failed');
  }, setupTimeout);

  /** A scenario's test. `needs` in its `route` lets it run alone; without it the body starts from the screen it finds. */
  return (...args: [Body] | [Route, Body]) => {
    const [route, body] = args.length === 1 ? [{}, args[0]] : args;
    const { needs, leaves } = route;
    return step(
      async () => {
        await body(session);
        if (leaves) reached = Math.max(reached, placeIndex(leaves));
      },
      needs && (() => reach(needs)),
    );
  };
};
