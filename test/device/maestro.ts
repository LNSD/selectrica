import { globSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { it as base, inject } from 'vitest';
import { flowsOf } from '../../packages/android-runner/src/journey-flows.ts';
import { redact } from '../../packages/android-runner/src/redact.ts';
import { resetApp } from './debug-app';
import { attempt } from './maestro-driver';
import { adb, appId, evidence, keep, shell } from './screen';

const { serial } = inject('device');

type Journey =
  | { readonly flow: 'home' | 'catalogue-themes' }
  | { readonly flow: 'catalogue'; readonly appearance: 'light' | 'dark' };

/** What Maestro gets for one attempt at each flow. The scrolls of the catalogue can take minutes on a busy host. */
const limitSeconds: Record<Journey['flow'], number> = {
  home: 300,
  catalogue: 600,
  'catalogue-themes': 900,
};

/** A test's budget: two attempts, and five minutes to reset the app and keep the evidence. */
export const journeyTimeout = (flow: Journey['flow']) =>
  (2 * flowsOf(flow).length * limitSeconds[flow] + 300) * 1000;

/** What failed: the app, the device or its tools, the step before the journey, or the journey's time. */
type FailureKind = 'app' | 'device' | 'prerequisite' | 'timeout';

type Verdict =
  | { readonly outcome: 'passed'; readonly screenshots: ReadonlyArray<string> }
  | { readonly outcome: 'failed'; readonly kind: FailureKind; readonly message: string };

const failed = (kind: FailureKind, message: string): Verdict => ({
  outcome: 'failed',
  kind,
  message,
});

/** The code-test skill's evidence.ts reads the kind from this ending, as it does for test/device/screen.ts. */
const failure = (kind: FailureKind, message: string, directory: string) =>
  new Error(`${message}\n[${kind} failure; evidence: ${directory}]`);

/** Does what a journey needs first. Its failure says nothing about the app. */
const prerequisite = <A>(body: () => A) => {
  try {
    return body();
  } catch (error) {
    throw failure('prerequisite', (error as Error).message, evidence);
  }
};

const readNightMode = () => {
  const answer = shell('cmd uimode night');
  const mode = /^Night mode: (\w+)/m.exec(answer)?.[1];
  if (mode === undefined) throw new Error(`the night mode could not be read: ${answer.trim()}`);
  return mode;
};
const setNightMode = (mode: string) => shell(`cmd uimode night ${mode}`);

/** The screenshots the flow asked for, in the order of the numbers in their names. */
const screenshotsIn = (directory: string) =>
  globSync('**/takeScreenshot/*.png', { cwd: directory })
    .map((path) => basename(path))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

/** Keeps the app's own log lines since the journey began: its trace apart, the rest bounded and masked. */
const keepLog = (directory: string, since: string) => {
  const packages = shell(`pm list packages -U ${appId}`).split(/\r?\n/);
  const line = packages.find((entry) => entry.startsWith(`package:${appId} uid:`));
  const uid = /uid:(\d+)/.exec(line ?? '')?.[1];
  if (uid === undefined) throw new Error(`${appId} is not installed`);
  const lines = adb('logcat', '-d', '-v', 'threadtime', '-T', since, '--uid', uid).split('\n');
  const marker = 'selectrica-trace ';
  const trace = lines.filter((entry) => entry.includes(marker));
  const others = lines.filter((entry) => !entry.includes(marker));
  writeFileSync(
    join(directory, 'trace.jsonl'),
    trace.map((entry) => `${entry.slice(entry.indexOf(marker) + marker.length)}\n`).join(''),
  );
  writeFileSync(join(directory, 'logcat.txt'), redact(others.slice(-500).join('\n')));
};

/** Keeps one piece of evidence. What cannot be read is noted, and must not hide how the journey ended. */
const attemptToKeep = (directory: string, name: string, body: () => void) => {
  try {
    body();
  } catch (error) {
    writeFileSync(join(directory, `${name}-unavailable.txt`), `${(error as Error).message}\n`);
  }
};

/** Plays the journey, twice only when Maestro could not reach the device. An assertion is never tried again. */
const play = async (
  journey: Journey,
  directory: string,
  since: string,
  signal: AbortSignal,
): Promise<Verdict> => {
  try {
    const options = {
      serial,
      appId,
      signal,
      since,
      flow: journey.flow,
      pass: journey.flow === 'catalogue' ? journey.appearance : 'default',
      timeout: String(limitSeconds[journey.flow]),
    };
    let folder = join(directory, 'attempt-1');
    let result = await attempt({ ...options, directory: folder, retryAllowed: true });
    if (result.outcome === 'retry') {
      folder = join(directory, 'attempt-2');
      result = await attempt({ ...options, directory: folder, retryAllowed: false });
    }
    switch (result.outcome) {
      case 'pass':
        return { outcome: 'passed', screenshots: screenshotsIn(folder) };
      case 'assertion':
      case 'crash':
        return failed('app', result.message);
      case 'timeout':
        return failed('timeout', result.message);
      default:
        return failed('device', result.message);
    }
  } catch (error) {
    return failed('device', (error as Error).message);
  }
};

/**
 * Runs a journey from a fresh install's state, and returns the names of the screenshots its flow took. Keeps its
 * evidence whether it passes or fails.
 */
const runJourney = async (journey: Journey, signal: AbortSignal) => {
  const name = journey.flow === 'catalogue' ? `catalogue-${journey.appearance}` : journey.flow;
  const directory = join(evidence, name);
  mkdirSync(directory, { recursive: true });
  const startedAt = new Date();
  // The device's own clock, which stamps its log.
  const since = prerequisite(() => shell('date +%s.%N').trim());
  prerequisite(() => {
    resetApp();
    if (journey.flow === 'catalogue') setNightMode(journey.appearance === 'dark' ? 'yes' : 'no');
    if (journey.flow === 'catalogue-themes') setNightMode('no');
  });

  const verdict = await play(journey, directory, since, signal);

  const seconds = (Date.now() - startedAt.getTime()) / 1000;
  writeFileSync(
    join(directory, 'summary.json'),
    `${JSON.stringify({ journey, serial, startedAt, seconds, ...verdict }, null, 2)}\n`,
  );
  attemptToKeep(directory, 'last-screen', () => keep(`${name}/last-screen`));
  attemptToKeep(directory, 'logcat', () => keepLog(directory, since));
  if (verdict.outcome === 'failed') throw failure(verdict.kind, verdict.message, directory);
  return verdict.screenshots;
};

/** Vitest's `it` with `runJourney`, which leaves the device in the appearance it had before the test. */
export const it = base.extend('runJourney', async ({ signal }, { onCleanup }) => {
  const nightMode = prerequisite(readNightMode);
  onCleanup(() => {
    setNightMode(nightMode);
  });
  return (journey: Journey) => runJourney(journey, signal);
});
