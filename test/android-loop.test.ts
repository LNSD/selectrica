// Runs the code-test skill's android-loop runner in a temporary Git repository, with a stub `just` on PATH that
// records each recipe it is asked for, so the loop's own decisions are checked without a device.
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const LOOP = resolve('.agents/skills/code-test/scripts/android-loop.ts');

// STUB_FAIL names a recipe that exits 1, STUB_FINGERPRINT the source fingerprint,
// STUB_SLEEP how long android-test takes.
const STUB = `#!/usr/bin/env bash
echo "$*" >>"$STUB_LOG"
case "$1" in
android-source-fingerprint) echo "\${STUB_FINGERPRINT:-fp1}" ;;
android-status) exit 1 ;;
android-start)
  mkdir -p .android-target
  printf 'export ANDROID_SERIAL=emulator-5554\\nexport ANDROID_TARGET_KIND=%s\\nexport ANDROID_RUN_DIR=%s\\n' "\${STUB_KIND:-emulator}" "$PWD/.android-target/run" >.android-target/target.env
  ;;
android-build)
  mkdir -p dist/android
  touch dist/android/selectrica-release.apk
  # Records the catalogue only when the build was asked for it, as android-build does.
  catalogue=false
  [[ "\${EXPO_PUBLIC_CATALOGUE:-}" == 1 ]] && catalogue=true
  printf '{"sourceFingerprint":"%s","abi":"x86_64","catalogue":%s,"apk":"dist/android/selectrica-release.apk","revision":"stub"}' "\${STUB_FINGERPRINT:-fp1}" "$catalogue" >dist/android/selectrica-release.json
  ;;
android-test)
  [[ -n "\${STUB_SLEEP:-}" ]] && sleep "$STUB_SLEEP"
  evidence="$PWD/.android-target/run/tests/stub"
  mkdir -p "$evidence"
  echo '{"outcome":"pass"}' >"$evidence/summary.json"
  echo "evidence: $evidence"
  ;;
android-stop)
  # Slow enough that a second stop would start while the first runs.
  sleep 0.3
  rm -f .android-target/target.env
  ;;
esac
[[ "$1" != "\${STUB_FAIL:-}" ]]
`;

interface Run {
  exitCode: number | null;
  /** The recipe of each call; `commands` has each with its arguments. */
  calls: string[];
  commands: string[];
  summary: {
    status: string;
    firstFailure?: { step: string };
    skipped: string[];
    target?: { ownedByLoop: boolean };
    steps: { step: string; outcome: string; evidence?: string }[];
    artifacts: { apk?: string; evidence?: string };
  };
}

function repository(): string {
  const dir = mkdtempSync(join(tmpdir(), 'android-loop-'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'just'), STUB);
  chmodSync(join(dir, 'bin', 'just'), 0o755);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 't');
  return dir;
}

function writeRecord(
  dir: string,
  fingerprint: string,
  abi: string | null = 'x86_64',
  catalogue = true,
): void {
  mkdirSync(join(dir, 'dist', 'android'), { recursive: true });
  writeFileSync(join(dir, 'dist', 'android', 'selectrica-release.apk'), '');
  writeFileSync(
    join(dir, 'dist', 'android', 'selectrica-release.json'),
    JSON.stringify({
      sourceFingerprint: fingerprint,
      abi,
      catalogue,
      apk: 'dist/android/selectrica-release.apk',
    }),
  );
}

function runLoop(
  dir: string,
  env: Record<string, string> = {},
  interruptAt?: string,
  flags: string[] = [],
): Promise<Run> {
  const log = join(dir, 'calls.log');
  writeFileSync(log, '');
  const commands = () => readFileSync(log, 'utf8').split('\n').filter(Boolean);
  const calls = () => commands().map((command) => command.split(' ')[0]);
  return new Promise((done, fail) => {
    const child = spawn('node', [LOOP, '--once', ...flags], {
      cwd: dir,
      // A stub still running after the loop exits must not hold the test open.
      stdio: 'ignore',
      // Its own process group, so Ctrl-C can reach the loop and its steps, as from a terminal.
      detached: true,
      env: { ...process.env, ...env, PATH: `${dir}/bin:${process.env.PATH}`, STUB_LOG: log },
    });
    if (interruptAt) {
      const poll = setInterval(() => {
        if (calls().includes(interruptAt)) {
          clearInterval(poll);
          if (child.pid) process.kill(-child.pid, 'SIGINT');
        }
      }, 50);
      child.on('exit', () => clearInterval(poll));
    }
    child.on('exit', (exitCode) => {
      const summary = join(dir, '.android-target', 'loop', 'latest.json');
      if (!existsSync(summary)) {
        fail(new Error(`android-loop exited ${exitCode} without a summary; is ${LOOP} there?`));
        return;
      }
      done({
        exitCode,
        calls: calls(),
        commands: commands(),
        summary: JSON.parse(readFileSync(summary, 'utf8')),
      });
    });
  });
}

// Each case starts Node and the runner; under Stryker's instrumented run that exceeds the 5 s default.
describe('android-loop', { timeout: 30_000 }, () => {
  test('a failing gate fails the pass and skips the device steps', async () => {
    const run = await runLoop(repository(), { STUB_FAIL: 'lint' });
    expect(run.exitCode).toBe(1);
    expect(run.summary.status).toBe('failed');
    expect(run.summary.firstFailure?.step).toBe('lint');
    for (const step of ['android-target', 'android-build', 'android-test home']) {
      expect(run.summary.skipped).toContain(`${step} (an earlier step failed)`);
    }
    expect(run.calls).not.toContain('android-start');
  });

  test('a passing pass owns the target it started and stops it once', async () => {
    const run = await runLoop(repository());
    expect(run.exitCode).toBe(0);
    expect(run.summary.status).toBe('passed');
    expect(run.summary.target?.ownedByLoop).toBe(true);
    expect(run.calls.filter((call) => call === 'android-stop')).toHaveLength(1);
  });

  test('the evidence directory is the one android-test printed', async () => {
    const dir = repository();
    const run = await runLoop(dir);
    expect(run.summary.artifacts.evidence).toBe(join(dir, '.android-target/run/tests/stub'));
  });

  test('a build record of other source is rebuilt, one of this source reused', async () => {
    const stale = repository();
    writeRecord(stale, 'fp0');
    expect((await runLoop(stale)).calls).toContain('android-build');

    // A build of this source without the catalogue cannot run the catalogue journey.
    const plain = repository();
    writeRecord(plain, 'fp1', 'x86_64', false);
    expect((await runLoop(plain)).calls).toContain('android-build');

    const current = repository();
    writeRecord(current, 'fp1');
    const run = await runLoop(current);
    expect(run.calls).not.toContain('android-build');
    expect(run.summary.steps).toContainEqual(
      expect.objectContaining({ step: 'android-build', outcome: 'reused' }),
    );
  });

  test('an emulator gets an x86_64 build and a physical device an arm64-v8a one', async () => {
    expect((await runLoop(repository())).commands).toContain('android-build release x86_64');
    const device = await runLoop(repository(), { STUB_KIND: 'device' });
    expect(device.commands).toContain('android-build release arm64-v8a');
  });

  test('a record of this source for another ABI, or none, is rebuilt', async () => {
    for (const abi of ['arm64-v8a', null]) {
      const dir = repository();
      writeRecord(dir, 'fp1', abi);
      expect((await runLoop(dir)).commands).toContain('android-build release x86_64');
    }
  });

  test('the catalogue journey runs once per appearance, set before it, then restores the defaults', async () => {
    const run = await runLoop(repository(), {}, undefined, ['--flow', 'catalogue']);
    expect(run.summary.status).toBe('passed');
    expect(
      run.summary.steps
        .map((s) => s.step)
        .filter((s) => s.includes('catalogue') || s.includes('appearance')),
    ).toEqual(
      ['light', 'dark', 'text-scale-2', 'high-contrast'].flatMap((pass) => [
        `android-appearance ${pass}`,
        `android-test catalogue ${pass}`,
      ]),
    );
    // Each pass names its own evidence directory.
    const tests = run.summary.steps.filter((s) => s.step.startsWith('android-test catalogue'));
    expect(tests.every((s) => s.evidence !== undefined)).toBe(true);
    // Four passes, then the defaults.
    expect(run.calls.filter((call) => call === 'android-appearance')).toHaveLength(5);
  });

  test('the catalogue journey runs on a build that holds the catalogue', async () => {
    const dir = repository();
    await runLoop(dir, {}, undefined, ['--flow', 'catalogue']);
    const record = JSON.parse(
      readFileSync(join(dir, 'dist', 'android', 'selectrica-release.json'), 'utf8'),
    );
    expect(record.catalogue).toBe(true);
  });

  test('a failed catalogue pass still restores the defaults', async () => {
    const run = await runLoop(repository(), { STUB_FAIL: 'android-test' }, undefined, [
      '--flow',
      'catalogue',
    ]);
    expect(run.summary.status).not.toBe('passed');
    expect(run.commands.filter((command) => command.startsWith('android-appearance'))).toEqual([
      'android-appearance light',
      'android-appearance default',
    ]);
  });

  test('a skipped build names no APK, even one of this source', async () => {
    const dir = repository();
    writeRecord(dir, 'fp1');
    const run = await runLoop(dir, { STUB_FAIL: 'lint' });
    expect(run.summary.artifacts.apk).toBeUndefined();
  });

  test('Ctrl-C during the journey stops the target once and exits 130', async () => {
    const run = await runLoop(repository(), { STUB_SLEEP: '5' }, 'android-test');
    expect(run.exitCode).toBe(130);
    expect(run.calls.filter((call) => call === 'android-stop')).toHaveLength(1);
  });
});

describe('_android-failure-message', () => {
  const message = (xml: string) => {
    const report = join(mkdtempSync(join(tmpdir(), 'junit-')), 'report.xml');
    writeFileSync(report, xml);
    return execFileSync('just', ['_android-failure-message', report], { encoding: 'utf8' }).trim();
  };
  const expected = 'Assertion is false: "selectrica" is visible';

  test('reads the message attribute (Maestro 1)', () => {
    expect(
      message(
        '<testcase><failure message="Assertion is false: &quot;selectrica&quot; is visible" type="x"/></testcase>',
      ),
    ).toBe(expected);
  });

  test('reads the element text (Maestro 2)', () => {
    expect(
      message(
        '<testcase><failure>Assertion is false: &quot;selectrica&quot; is visible</failure></testcase>',
      ),
    ).toBe(expected);
  });
});
