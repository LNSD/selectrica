import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, inject } from 'vitest';
import releases from '../../multica-releases.json' with { type: 'json' };
import { type BoundServer, makeToken, signInAccount, startServer } from '../bounds/server';
import {
  adb,
  appId,
  evidence,
  launch,
  run,
  shell,
  step,
  tap,
  typeText,
  waitForText,
} from './screen';

/** Allow server startup and first bundle on a cold machine. */
export const setupTimeout = 600_000;
/** Default budget for a device interaction and its assertions. */
export const stepTimeout = 180_000;
const { serial, metroPort } = inject('device');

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
  await waitForText(`Sign in to ${serverAddress}`);
};

type Session = {
  readonly server: BoundServer;
  readonly serverAddress: string;
  readonly signIn: string;
  readonly token: string;
  readonly whilePaused: (body: () => Promise<void>) => Promise<void>;
};

/** Register once per journey. Vitest owns the lease, and these hooks own the server and Metro. */
export const selfHosted = () => {
  let session: Session;
  let metro: ChildProcess | undefined;
  let server: BoundServer | undefined;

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

  beforeAll(async () => {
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
  }, setupTimeout);

  afterAll(async () => {
    if (serial) {
      try {
        setAnimationScales('1');
        adb('reverse', '--remove-all');
      } catch {}
    }
    try {
      // The next file uses the same port. Its readiness check must not see the old Metro.
      if (metro && metro.exitCode === null && metro.signalCode === null) {
        const child = metro;
        const exited = once(child, 'exit');
        const force = setTimeout(() => child.kill('SIGKILL'), 5000);
        try {
          child.kill();
          await exited;
        } finally {
          clearTimeout(force);
        }
      }
    } finally {
      await server?.stop();
    }
    console.log(`evidence: ${evidence}`);
  }, setupTimeout);

  return (body: (session: Session) => Promise<void>) => step(() => body(session));
};
