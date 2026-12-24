// Only runners that know the full scope of a check can publish its result. A filtered
// Vitest report or an individual acceptance criterion cannot prove a whole suite.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  accessSync,
  constants,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { Option, Schema } from 'effect';
import { GATES } from './watch.ts';

const Scope = Schema.Literals([...GATES, 'test-bounds', 'functional', 'remaining-device']);
type Scope = typeof Scope.Type;

// Only the two device scopes share a report. Its tags distinguish which group ran.
const reports = {
  'fmt-check': undefined,
  check: undefined,
  lint: undefined,
  test: 'test',
  'test-mobile': 'test-mobile',
  'test-bounds': 'test-bounds',
  functional: 'android-self-hosted',
  'remaining-device': 'android-self-hosted',
} satisfies Record<Scope, string | undefined>;

const Passed = Schema.Struct({
  version: Schema.Literal(1),
  scope: Scope,
  revision: Schema.String,
  inputs: Schema.String,
  result: Schema.Literal('passed'),
  started: Schema.Finite,
  durationMs: Schema.Finite,
});
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Passed), {
  onExcessProperty: 'error',
});

function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', timeout: 10000 });
}

// Git supplies the tracked inputs. Include the actual runtime and installed dependency
// resolution too. Store only a digest of environment values, never the values themselves.
function snapshot() {
  if (process.env.CI || git('status', '--porcelain', '--untracked-files=all')) return;
  const revision = git('rev-parse', 'HEAD').trim();
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir').trim();
  accessSync(common, constants.W_OK);
  const hash = createHash('sha256');
  hash.update(JSON.stringify([process.platform, process.arch, process.execPath, process.version]));
  hash.update(readFileSync('node_modules/.pnpm/lock.yaml'));
  for (const key of Object.keys(process.env).sort()) {
    if (/^(EXPO_PUBLIC_|VITEST_|NODE_|TZ$|LANG$)/.test(key))
      hash.update(JSON.stringify([key, process.env[key]]));
  }
  for (const file of readdirSync('.').sort()) {
    if (/^\.env($|\.)/.test(file)) hash.update(JSON.stringify([file, readFileSync(file, 'utf8')]));
  }
  const inputs = hash.digest('hex');
  // Worktrees of one clone share evidence. Never read a receipt from the checked-out tree.
  const directory = join(common, 'selectrica-verification', revision, inputs);
  return { revision, inputs, directory };
}

// Like the Vitest selector, the CLI reads the local Git state synchronously. An
// unavailable cache must leave a usable path to running every check from scratch.
export function verificationCandidate({ recheck = false } = {}) {
  try {
    const source = snapshot();
    if (source) return { ...source, recheck };
  } catch (error) {
    console.warn('verification: cannot identify inputs, running checks', error);
    return undefined;
  }
}

type Candidate = ReturnType<typeof verificationCandidate>;

/** Reused steps apply only while the whole pass is still checking the same source. */
export function candidateChanged(candidate: Candidate) {
  return candidate !== undefined && verificationCandidate()?.directory !== candidate.directory;
}

type Check =
  | { kind: 'run' }
  | { kind: 'reused'; detail: string }
  | {
      kind: 'record';
      path: string;
      token: string;
      started: number;
      inputs: string;
      scope: Scope;
      candidate: NonNullable<Candidate>;
    };

function replace(path: string, text: string) {
  const temp = `${path}.${randomUUID()}`;
  writeFileSync(temp, text, { mode: 0o600 });
  renameSync(temp, path);
}

function scopeInputs(inputs: string, scope: Scope) {
  if (reports[scope] !== 'android-self-hosted' && scope !== 'test-bounds') return inputs;
  const { ANDROID_HOME, ANDROID_GPU, JAVA_HOME, DOCKER_HOST, ANDROID_TEST_PASS } = process.env;
  const environment = [
    inputs,
    ANDROID_HOME,
    ANDROID_GPU,
    JAVA_HOME,
    DOCKER_HOST,
    ANDROID_TEST_PASS,
  ];
  return createHash('sha256').update(JSON.stringify(environment)).digest('hex');
}

export function beginCheck(candidate: Candidate, scope: Scope): Check {
  if (!candidate || candidateChanged(candidate)) return { kind: 'run' };
  const inputs = scopeInputs(candidate.inputs, scope);
  const path = join(candidate.directory, `${scope}.json`);
  if (!candidate.recheck) {
    try {
      const prior = Option.getOrUndefined(decode(readFileSync(path, 'utf8')));
      if (
        prior &&
        prior.scope === scope &&
        prior.revision === candidate.revision &&
        prior.inputs === inputs &&
        prior.started > 0 &&
        prior.durationMs >= 0 &&
        prior.started + prior.durationMs <= Date.now()
      ) {
        const detail = `reused ${scope} from ${prior.revision} at ${new Date(prior.started).toISOString()}`;
        console.log(`verification: ${detail}`);
        return { kind: 'reused', detail };
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        console.warn(`verification: unreadable result, running ${scope}`, error);
      }
    }
  }
  // Replace any earlier pass before starting. Failure, cancellation or a newer
  // attempt must not leave the old pass eligible for the next handoff.
  const token = JSON.stringify({ running: randomUUID() });
  try {
    mkdirSync(candidate.directory, { recursive: true, mode: 0o700 });
    replace(path, token);
  } catch (error) {
    console.warn(`verification: cannot start recording ${scope}, running fresh`, error);
    return { kind: 'run' };
  }
  return { kind: 'record', path, token, started: Date.now(), scope, candidate, inputs };
}

const suite = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      success: Schema.Literal(true),
      testResults: Schema.Array(
        Schema.Struct({
          assertionResults: Schema.Array(
            Schema.Struct({ status: Schema.String, tags: Schema.Array(Schema.String) }),
          ),
        }),
      ),
      startTime: Schema.Finite,
    }),
  ),
);

// Exit zero alone cannot distinguish a complete suite from a run with skipped tests.
function completeSuite(scope: Scope, started: number) {
  const name = reports[scope];
  if (!name) return true;
  const report = readFileSync(`.expo/${name}-results.json`, 'utf8');
  const result = Option.getOrUndefined(suite(report));
  if (!result || result.startTime < started) return false;
  const tests = result.testResults.flatMap((file) => file.assertionResults);
  const selected =
    name === 'android-self-hosted'
      ? tests.filter((test) => test.tags.includes('functional') === (scope === 'functional'))
      : tests;
  return selected.length > 0 && selected.every((test) => test.status === 'passed');
}

export function recordPass(check: Check) {
  if (check.kind !== 'record') return;
  try {
    publish(check);
  } catch (error) {
    console.warn(`verification: cannot save ${check.scope} evidence`, error);
  }
}

function publish(check: Extract<Check, { kind: 'record' }>) {
  const { candidate, path, token, scope, started } = check;
  if (candidateChanged(candidate)) return;
  if (!completeSuite(scope, started)) {
    console.warn(`verification: incomplete ${scope} report, cannot reuse this pass`);
    return;
  }
  // A file can be edited and restored while the check is running.
  for (const file of git('ls-files', '-z').split('\0')) {
    if (file && statSync(file).mtimeMs > started) return;
  }
  if (readFileSync(path, 'utf8') !== token) return;
  const passed: typeof Passed.Type = {
    version: 1,
    scope,
    revision: candidate.revision,
    inputs: check.inputs,
    result: 'passed',
    started,
    durationMs: Date.now() - started,
  };
  replace(path, JSON.stringify(passed));
}
