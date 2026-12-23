#!/usr/bin/env node
// Exports, reviews, compares and carries verification evidence. The format is in ../references/evidence.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { LoopSummary } from '@selectrica/android-runner/summary';
import { Result, Schema } from 'effect';
import { compareEvidence, printComparison } from './evidence-compare.ts';

const VERSION = 1;
const RECORDS = 'evidence.json';

const Text = Schema.NonEmptyString;
const Sha = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/));
const Digest = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));
// Attachments are flat, so a name with a directory in it is never read.
const FileName = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/));
const RepoPath = Schema.String.check(Schema.isPattern(/^(?![/~])(?!.*(^|\/)\.\.(\/|$)).+$/));
const Time = Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/));
const Duration = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const Paths = Schema.Array(RepoPath).check(Schema.isMinLength(1));
const Environment = Schema.Record(Schema.String, Text);
const Owner = Schema.Literals(['Builder', 'Tester', 'Verifier', 'Coverage Reviewer']);

const Attached = Schema.Struct({ file: FileName, sha256: Digest });
const Carried = Schema.Struct({ revision: Sha, owner: Owner, reason: Text });

// What the row of the verification plan says; L3 and L4 state why a lower level cannot show it.
const planned = { criterion: Text, owner: Owner, dependencies: Paths };
const HostLevel = Schema.Struct({
  level: Schema.Literals(['L0', 'L1', 'L2']),
  justification: Schema.optionalKey(Text),
});
const DeviceLevel = Schema.Struct({ level: Schema.Literals(['L3', 'L4']), justification: Text });

// What was observed. The proof repeats it, so a record edited afterwards no longer matches its proof.
const observed = {
  revision: Sha,
  dirty: Schema.Boolean,
  // `version` is the Git blob of the scenario file at `revision`.
  scenario: Schema.Struct({ path: RepoPath, test: Schema.optionalKey(Text), version: Sha }),
  environment: Environment,
};
const ran = {
  ...observed,
  // Where it ran, from the runner alone: `environment` also takes the author's own facts, so no rule reads it.
  // `none` is a loop that got no device.
  target: Schema.Literals(['host', 'emulator', 'device', 'none']),
  runner: Schema.Literals(['vitest', 'android-loop']),
  observedAt: Time,
  durationMs: Duration,
};
const Check = Schema.Struct({
  name: Text,
  result: Schema.Literals(['passed', 'failed', 'skipped']),
  durationMs: Duration,
});
const Proof = Schema.Struct({
  ...ran,
  result: Schema.Literals(['passed', 'failed', 'blocked']),
  checks: Schema.Array(Check),
});
type Proof = typeof Proof.Type;

const withProof = { proof: Attached, files: Schema.Array(Attached) };
const Finished = Schema.Struct({
  ...ran,
  ...withProof,
  result: Schema.Literals(['passed', 'failed']),
  carried: Schema.Array(Carried),
});
// Stopped before the app gave an answer.
const Stopped = Schema.Struct({
  ...ran,
  ...withProof,
  result: Schema.Literal('blocked'),
  reason: Text,
});
// No run started, so there is no proof.
const NotStarted = Schema.Struct({
  ...observed,
  result: Schema.Literals(['blocked', 'unrun']),
  reason: Text,
});

// Keys the format does not know are an error, or a later addition could be ignored in silence.
const strict = { errors: 'all', onExcessProperty: 'error' } as const;
const decodePlanned = Schema.decodeUnknownResult(Schema.Struct(planned), strict);
const decodeHost = Schema.decodeUnknownResult(HostLevel, strict);
const decodeDevice = Schema.decodeUnknownResult(DeviceLevel, strict);
const decodeFinished = Schema.decodeUnknownResult(Finished, strict);
const decodeStopped = Schema.decodeUnknownResult(Stopped, strict);
const decodeNotStarted = Schema.decodeUnknownResult(NotStarted, strict);
const decodeProof = Schema.decodeUnknownResult(Schema.fromJsonString(Proof), strict);

type Decoded<A> = Result.Result<A, Schema.SchemaError>;
type Level = typeof HostLevel.Type | typeof DeviceLevel.Type;
type Outcome = typeof Finished.Type | typeof Stopped.Type | typeof NotStarted.Type;

const decodeLevel = ({
  level,
  justification,
}: {
  level?: unknown;
  justification?: unknown;
}): Decoded<Level> =>
  (level === 'L3' || level === 'L4' ? decodeDevice : decodeHost)(
    justification === undefined ? { level } : { level, justification },
  );

export type EvidenceRecord = Schema.Struct.Type<typeof planned> & Level & Outcome;

const attachedTo = (record: EvidenceRecord): ReadonlyArray<typeof Attached.Type> =>
  'proof' in record ? [record.proof, ...record.files] : [];

const Entry = Schema.Struct({
  ...planned,
  level: Schema.Literals(['L0', 'L1', 'L2', 'L3', 'L4']),
  justification: Schema.optionalKey(Text),
  scenario: Schema.Struct({ path: RepoPath, test: Schema.optionalKey(Text) }),
  environment: Schema.optionalKey(Environment),
  /** The runner's own summary. The result, revision and duration come from it. */
  summary: Schema.optionalKey(Text),
  files: Schema.optionalKey(Schema.Array(Text)),
  /** Only for a check with no summary. */
  result: Schema.optionalKey(Schema.Literals(['blocked', 'unrun'])),
  reason: Schema.optionalKey(Text),
});
type Entry = typeof Entry.Type;

const Source = Schema.Struct({
  revision: Sha,
  dirty: Schema.Boolean,
  target: Schema.Literals(['host', 'emulator']),
  environment: Environment,
});
const VitestResults = Schema.Struct({
  startTime: Schema.Finite,
  testResults: Schema.Array(
    Schema.Struct({
      name: Text,
      status: Text,
      startTime: Schema.Finite,
      endTime: Schema.Finite,
      assertionResults: Schema.Array(
        Schema.Struct({
          fullName: Text,
          status: Text,
          duration: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
          failureMessages: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
        }),
      ),
    }),
  ),
});
class Refused extends Error {}
const refuse = (message: string): never => {
  throw new Refused(message);
};

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const gitObject = (name: string) => {
  try {
    return git('rev-parse', '--verify', '--quiet', '--end-of-options', name);
  } catch {
    return undefined;
  }
};
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const writeJson = (path: string, value: unknown) =>
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const readJson = <A>(path: string, schema: Schema.Decoder<A>, options = {}): A => {
  if (!existsSync(path)) return refuse(`${path} is missing`);
  const decoded = Schema.decodeUnknownResult(Schema.fromJsonString(schema), {
    errors: 'all',
    ...options,
  })(readFileSync(path, 'utf8'));
  return Result.isSuccess(decoded) ? decoded.success : refuse(`${path}: ${decoded.failure}`);
};

// --- Private data ---------------------------------------------------------------------------

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PRIVATE: ReadonlyArray<readonly [string, RegExp]> = [
  [
    'an absolute path',
    /(?<![\w.:/-])\/(?:home|Users|root|tmp|var|data|mnt|srv|opt|private|nix|run|workspace)\/|[A-Za-z]:\\\\?[A-Za-z]|file:\/\//,
  ],
  [
    'a token',
    /\bmul_\w{8,}|\bgh[a-z]_\w{16,}|\bgithub_pat_\w{16,}|\bsk-[\w-]{16,}|\beyJ[\w-]{8,}\.[\w-]{8,}|bearer\s+[\w.~+/=-]{12,}|-----BEGIN /i,
  ],
  [
    'a credential',
    /(?:authorization|token|password|secret|api[_-]?key|cookie)\\?"?\s*[=:]\s*\\?"?(?!<redacted>)[^\s"\\,;]{6,}/i,
  ],
  ['a URL with a login', /\/\/[^\s/"@]+:[^\s/"@]+@/],
  ['an email address', /[\w.+-]+@(?!example\.(?:com|org|net)\b)[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}/],
  [
    'a private network address',
    /(?<![\d.])(?:192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|10\.(?!0\.2\.)\d+)\.\d+(?:\.\d+)?(?![\d.])/,
  ],
];

/** Names the kinds of private data in `text`, never the data. */
const privateIn = (text: string) => {
  const found = PRIVATE.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
  if (text.includes(process.cwd()) || text.includes(homedir())) found.push('a local path');
  for (const [kind, name] of [
    ['the user name of this machine', userInfo().username],
    ['the name of this machine', hostname()],
  ] as const)
    if (name.length > 3 && new RegExp(`(?<!\\w)${escaped(name)}(?!\\w)`, 'i').test(text))
      found.push(kind);
  return [...new Set(found)];
};

// PNG, JPEG and WebP, by their first bytes and not by a name anyone can give a text file.
const isImage = (content: string) =>
  content.startsWith('\x89PNG\r\n\x1a\n') ||
  content.startsWith('\xff\xd8\xff') ||
  (content.startsWith('RIFF') && content.startsWith('WEBP', 8));

const refusePrivate = (directory: string, names: ReadonlyArray<string>) => {
  const problems = names.flatMap((name) => {
    const path = join(directory, name);
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return [];
    const content = readFileSync(path, 'latin1');
    // Compressed bytes match short patterns by chance; the person who attaches an image looks at it.
    return privateIn(isImage(content) ? name : `${name}\n${content}`).map(
      (kind) => `${name}: ${kind}`,
    );
  });
  if (problems.length > 0) refuse(`private data found:\n  ${problems.join('\n  ')}`);
};

// --- Export ---------------------------------------------------------------------------------

type Observation = Pick<
  Proof,
  'runner' | 'target' | 'revision' | 'dirty' | 'observedAt' | 'durationMs' | 'result' | 'checks'
> & { environment: Record<string, string>; reason: string; endedAt: number };

const fromVitest = (summary: string, { scenario }: Entry): Observation => {
  const source = readJson(`${summary}.source`, Source);
  // Written when the run ends, so a run that was stopped has none.
  const exitCode = readJson(`${summary}.exit`, Schema.Finite);
  const results = readJson(summary, VitestResults);
  const root = git('rev-parse', '--show-toplevel');
  const file =
    results.testResults.find(({ name }) => relative(root, name) === scenario.path) ??
    refuse(`${summary} holds no run of ${scenario.path}`);
  const selected = file.assertionResults.filter(
    ({ fullName }) => scenario.test === undefined || fullName === scenario.test,
  );
  if (scenario.test !== undefined && selected.length === 0 && file.assertionResults.length > 0)
    refuse(`${scenario.path} has no test named "${scenario.test}"`);
  const checks = selected.map(({ fullName, status, duration }): typeof Check.Type => ({
    name: fullName,
    result: status === 'passed' ? 'passed' : status === 'failed' ? 'failed' : 'skipped',
    durationMs: duration ?? 0,
  }));
  const failures = selected.filter(({ status }) => status === 'failed');
  // keepFailure in test/device/screen.ts ends the message of a failure that did not judge the scenario this way.
  const notJudged = failures.filter(({ failureMessages }) =>
    failureMessages?.some((message) =>
      /\[(?:device|prerequisite) failure; evidence:/.test(message),
    ),
  );
  // A hook that throws fails the file and no test. An unhandled error shows only in the exit code.
  const brokeOutsideTests =
    (file.status !== 'passed' &&
      !file.assertionResults.some(({ status }) => status === 'failed')) ||
    (exitCode !== 0 && results.testResults.every(({ status }) => status === 'passed'));
  const passed =
    !brokeOutsideTests && checks.length > 0 && checks.every(({ result }) => result === 'passed');
  return {
    runner: 'vitest',
    revision: source.revision,
    dirty: source.dirty,
    target: source.target,
    environment: source.environment,
    observedAt: new Date(results.startTime).toISOString(),
    endedAt: Math.max(...results.testResults.map(({ endTime }) => endTime)),
    durationMs:
      scenario.test === undefined
        ? file.endTime - file.startTime
        : checks.reduce((total, { durationMs }) => total + durationMs, 0),
    result: passed ? 'passed' : failures.length > notJudged.length ? 'failed' : 'blocked',
    reason: brokeOutsideTests
      ? 'the run failed outside its tests'
      : notJudged.length > 0
        ? 'the device could not be read, or the app did not reach where the scenario starts'
        : 'a selected test did not run',
    checks,
  };
};

// The exit codes of android-test that say something about the app: assertion and crash.
const APP_FAILURES = [1, 5];

const fromLoop = (summary: string, { scenario, level }: Entry): Observation => {
  const pass = readJson(summary, LoopSummary);
  if (scenario.path !== `test/android/${pass.flow}.yaml` || scenario.test !== undefined)
    refuse(`${summary} ran the whole of test/android/${pass.flow}.yaml, not this scenario`);
  if (pass.durationMs === undefined || !['passed', 'failed'].includes(pass.status))
    return refuse(`${summary} is ${pass.status}, which is no result`);
  // android-journey.ts names the step after the flow, and the catalogue's two after their appearance too.
  const journey = `android-test ${pass.flow}`;
  const isJourney = (step: string) => step === journey || step.startsWith(`${journey} `);
  if (pass.status === 'passed') {
    if (!pass.steps.some(({ step }) => isJourney(step)))
      refuse(`${summary} has no ${journey} step`);
    if (level === 'L4' && !pass.steps.some(({ step }) => step === 'android-profile'))
      refuse(`${summary} has no android-profile step`);
  }
  const failure = pass.firstFailure;
  const ofApp =
    failure?.outcome === 'failed' &&
    ((isJourney(failure.step) && APP_FAILURES.includes(failure.exitCode)) ||
      (failure.step === 'android-profile' && failure.exitCode === 1));
  return {
    runner: 'android-loop',
    revision: pass.revision,
    dirty: pass.dirty,
    environment: {
      buildMode: pass.mode,
      sourceFingerprint: pass.sourceFingerprint,
    },
    target: pass.target?.kind ?? 'none',
    observedAt: pass.startedAt,
    endedAt: Date.parse(pass.startedAt) + pass.durationMs,
    durationMs: pass.durationMs,
    result: pass.status === 'passed' ? 'passed' : ofApp ? 'failed' : 'blocked',
    reason: `stopped at ${failure?.step ?? 'an unknown step'}`,
    checks: pass.steps.map(({ step, exitCode, durationMs }) => ({
      name: step,
      result: exitCode === 0 ? ('passed' as const) : ('failed' as const),
      durationMs,
    })),
  };
};

// The revision is read when a run starts, so an edit made while it ran is looked for here.
const editedDuring = (from: number, to: number) =>
  git('ls-files', '-z')
    .split('\0')
    .some((path) => {
      const changed = path && statSync(path, { throwIfNoEntry: false })?.mtimeMs;
      return changed && changed > from && changed <= to;
    });

const scenarioAt = (revision: string, scenario: Entry['scenario']) => ({
  ...scenario,
  version:
    gitObject(`${revision}:${scenario.path}`) ??
    refuse(`${scenario.path} is not in ${revision}: commit the scenario, then run it`),
});

const planOf = ({ criterion, owner, dependencies, ...entry }: Entry) => {
  const level = decodeLevel(entry);
  if (Result.isFailure(level)) return refuse(`${criterion}: ${level.failure}`);
  return { criterion, owner, dependencies, ...level.success };
};

const exportNotStarted = (entry: Entry): EvidenceRecord => {
  if (!entry.result || !entry.reason || entry.files)
    return refuse(
      `${entry.criterion}: give a summary, or a result of blocked or unrun and its reason`,
    );
  const revision = git('rev-parse', 'HEAD');
  return {
    ...planOf(entry),
    revision,
    dirty: git('status', '--porcelain') !== '',
    scenario: scenarioAt(revision, entry.scenario),
    environment: entry.environment ?? {},
    result: entry.result,
    reason: entry.reason,
  };
};

const exportRun = (
  entry: Entry,
  summary: string,
  prefix: string,
  output: string,
): EvidenceRecord => {
  const { criterion } = entry;
  if (entry.result || entry.reason)
    refuse(`${criterion}: the result comes from the summary; remove "result" and "reason"`);
  const plan = planOf(entry);
  const isLoop = 'steps' in readJson(summary, Schema.Record(Schema.String, Schema.Unknown));
  const { reason, endedAt, checks, result, ...run } = (isLoop ? fromLoop : fromVitest)(
    summary,
    entry,
  );
  const facts = {
    ...run,
    dirty: run.dirty || editedDuring(Date.parse(run.observedAt), endedAt),
    scenario: scenarioAt(run.revision, entry.scenario),
    // What the runner recorded wins over what the entry says.
    environment: { ...entry.environment, ...run.environment },
  };
  const attach = (file: string) => ({ file, sha256: sha256(join(output, file)) });
  const written: Proof = { ...facts, result, checks };
  writeJson(join(output, `${prefix}-proof.json`), written);
  const files = (entry.files ?? []).map((path) => {
    const name = `${prefix}-${basename(path).replace(/[^A-Za-z0-9._-]+/g, '-')}`;
    if (existsSync(join(output, name))) refuse(`${criterion}: two files are named ${name}`);
    copyFileSync(path, join(output, name));
    return attach(name);
  });
  const proof = attach(`${prefix}-proof.json`);
  return result === 'blocked'
    ? { ...plan, ...facts, proof, files, result, reason }
    : { ...plan, ...facts, proof, files, result, carried: [] };
};

const exportEntry = (entry: Entry, index: number, output: string): EvidenceRecord => {
  if (entry.summary === undefined) return exportNotStarted(entry);
  const name = entry.criterion.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return exportRun(entry, entry.summary, `${index + 1}-${name}`, output);
};

const exportEvidence = (entriesPath: string, output: string) => {
  const entries = readJson(entriesPath, Schema.Array(Entry), { onExcessProperty: 'error' });
  if (entries.length === 0) refuse(`${entriesPath} holds no entry`);
  if (existsSync(output)) refuse(`${output} already exists; name a new directory`);
  mkdirSync(output, { recursive: true });
  try {
    const records = entries.map((entry, index) => exportEntry(entry, index, output));
    writeJson(join(output, RECORDS), { version: VERSION, records });
    refusePrivate(output, [RECORDS, ...records.flatMap(attachedTo).map(({ file }) => file)]);
  } catch (error) {
    // Nothing half-made or private is left to attach.
    rmSync(output, { recursive: true });
    throw error;
  }
};

// --- Review ---------------------------------------------------------------------------------

export type Reviewed = {
  readonly criterion: string;
  readonly record: EvidenceRecord | undefined;
  /** Why the record cannot be reused without a new run; empty when it can be considered. */
  readonly problems: ReadonlyArray<string>;
};

const decodeRecord = (value: unknown): Result.Result<EvidenceRecord, string> => {
  const fields = Schema.decodeUnknownResult(Schema.Record(Schema.String, Schema.Unknown))(value);
  if (Result.isFailure(fields)) return Result.fail('is not an object');
  const { criterion, owner, dependencies, level, justification, ...outcome } = fields.success;
  // One variant is decoded, so the reasons name what this record lacks.
  const decodeOutcome =
    outcome.result === 'unrun' || (outcome.result === 'blocked' && !('proof' in outcome))
      ? decodeNotStarted
      : outcome.result === 'blocked'
        ? decodeStopped
        : decodeFinished;
  const plan = decodePlanned({ criterion, owner, dependencies });
  const levelled = decodeLevel({ level, justification });
  const run: Decoded<Outcome> = decodeOutcome(outcome);
  if (Result.isSuccess(plan) && Result.isSuccess(levelled) && Result.isSuccess(run))
    return Result.succeed({ ...plan.success, ...levelled.success, ...run.success });
  const parts: ReadonlyArray<Decoded<unknown>> = [plan, levelled, run];
  return Result.fail(
    parts.flatMap((part) => (Result.isFailure(part) ? [String(part.failure)] : [])).join('\n'),
  );
};

const attachmentProblem = (directory: string, { file, sha256: expected }: typeof Attached.Type) => {
  const path = join(directory, file);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return [`${file} is not accessible`];
  try {
    return sha256(path) === expected ? [] : [`${file} is not the file that was recorded`];
  } catch {
    return [`${file} is not accessible`];
  }
};

const revisionProblems = ({ revision, scenario, dependencies }: EvidenceRecord): string[] => {
  if (!gitObject(`${revision}^{commit}`))
    return [`revision ${revision} is not in this checkout; fetch it`];
  const { path, version } = scenario;
  return [
    ...(gitObject(`${revision}:${path}`) === version
      ? []
      : [`${path} at the revision is not scenario version ${version}`]),
    ...dependencies
      .filter((dependency) => !gitObject(`${revision}:${dependency.replace(/\/$/, '')}`))
      .map((dependency) => `dependency ${dependency} is not in the revision`),
  ];
};

const proofProblems = (
  path: string,
  record: Extract<EvidenceRecord, { proof: unknown }>,
): string[] => {
  const proof = decodeProof(readFileSync(path, 'utf8'));
  if (Result.isFailure(proof)) return [`the proof cannot be read: ${proof.failure}`];
  const { checks, ...facts } = proof.success;
  const problems = Object.entries(facts)
    .filter(([key, value]) => !isDeepStrictEqual(value, record[key as keyof typeof facts]))
    .map(([key]) => `the proof has another ${key}`);
  if (record.result === 'passed') {
    if (checks.length === 0 || checks.some(({ result }) => result !== 'passed'))
      problems.push('the proof holds a check that did not pass, or none');
    const { test } = record.scenario;
    if (test !== undefined && checks.some(({ name }) => name !== test))
      problems.push('the proof is of another test');
  }
  const needsDevice = record.level === 'L3' || record.level === 'L4';
  const onDevice = record.target === 'emulator' || record.target === 'device';
  if (needsDevice !== onDevice)
    problems.push(`${record.level} evidence cannot come from target "${record.target}"`);
  if (record.level === 'L4' && !checks.some(({ name }) => name === 'android-profile'))
    problems.push('L4 evidence holds no profile');
  return problems;
};

const recordProblems = (directory: string, record: EvidenceRecord): string[] => {
  const problems = record.result === 'passed' ? [] : [`the result is ${record.result}`];
  if (record.dirty) problems.push('the tree had changes that its revision does not hold');
  problems.push(...revisionProblems(record));
  if (!('proof' in record)) return problems;
  if ('carried' in record)
    for (const { revision } of record.carried)
      if (!gitObject(`${revision}^{commit}`))
        problems.push(`carried to ${revision}, which is not in this checkout; fetch it`);
  const missing = attachedTo(record).flatMap((attached) => attachmentProblem(directory, attached));
  return [
    ...problems,
    ...(missing.length > 0 ? missing : proofProblems(join(directory, record.proof.file), record)),
  ];
};

const Bundle = Schema.Struct({ version: Schema.Unknown, records: Schema.Array(Schema.Unknown) });

/** Reviews each record on its own. It never compares revisions: a record without problems may still be out of date. */
export const reviewEvidence = (directory: string): ReadonlyArray<Reviewed> => {
  const bundle = readJson(join(directory, RECORDS), Bundle);
  if (bundle.version !== VERSION)
    return refuse(`version ${JSON.stringify(bundle.version)} is unknown; this reads ${VERSION}`);
  if (bundle.records.length === 0) return refuse(`${RECORDS} holds no record`);
  const reviewed = bundle.records.map((value, index): Reviewed => {
    const decoded = decodeRecord(value);
    const named = (value as { criterion?: unknown } | null)?.criterion;
    const criterion = typeof named === 'string' && named ? named : `record ${index + 1}`;
    return Result.isSuccess(decoded)
      ? {
          criterion,
          record: decoded.success,
          problems: recordProblems(directory, decoded.success),
        }
      : { criterion, record: undefined, problems: [decoded.failure] };
  });
  const files = reviewed.flatMap(({ record }) => (record ? attachedTo(record) : []));
  refusePrivate(directory, [RECORDS, ...files.map(({ file }) => file)]);
  return reviewed;
};

const print = ({ criterion, record, problems }: Reviewed) => {
  console.log(`${problems.length === 0 ? 'reusable' : 'NOT REUSABLE'}  ${criterion}`);
  if (record) {
    const { level, owner, result, revision, scenario } = record;
    const took = 'durationMs' in record ? ` in ${Math.round(record.durationMs)} ms` : '';
    console.log(`  ${level} ${owner}: ${result}${took} at ${revision}`);
    console.log(`  ${scenario.path}${scenario.test ? ` > ${scenario.test}` : ''}`);
    if ('reason' in record) console.log(`  reason: ${record.reason}`);
    if ('carried' in record)
      for (const step of record.carried)
        console.log(`  carried to ${step.revision} by ${step.owner}: ${step.reason}`);
  }
  for (const problem of problems) console.log(`  - ${problem.replaceAll('\n', '\n    ')}`);
};

// --- Compare --------------------------------------------------------------------------------

/** Returns whether every record is kept. Writes the decisions beside the records and leaves the records alone. */
const compareRecords = (args: ReadonlyArray<string>): boolean => {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args: [...args],
        allowPositionals: true,
        options: { recheck: { type: 'string', multiple: true } },
      });
    } catch (error) {
      return refuse(`${(error as Error).message}\n${USAGE}`);
    }
  })();
  const [directory, name = 'HEAD', ...rest] = positionals;
  if (directory === undefined || rest.length > 0) return refuse(USAGE);
  if (git('status', '--porcelain') !== '')
    refuse('the worktree has uncommitted changes, which no revision holds; commit them first');
  const found = gitObject(`${name}^{commit}`);
  // A full revision can be right and only not fetched; any other name is a mistake.
  const candidate = found ?? (/^[0-9a-f]{40}$/.test(name) ? name : refuse(`${name} is no commit`));

  const reviewed = reviewEvidence(directory);
  const requests = (values.recheck ?? []).map((request) => {
    const [, criterion, reason] = /^([^=]+)=\s*(\S.*)$/s.exec(request) ?? [];
    if (criterion === undefined) return refuse(`--recheck takes <criterion>=<reason>`);
    if (!reviewed.some((one) => one.criterion === criterion)) refuse(`no record of ${criterion}`);
    return [criterion, reason] as const;
  });
  const comparison = compareEvidence(reviewed, candidate, found !== undefined, requests);
  const file = `comparison-${candidate.slice(0, 12)}.json`;
  writeJson(join(directory, file), comparison);
  try {
    refusePrivate(directory, [file]);
  } catch (error) {
    rmSync(join(directory, file));
    throw error;
  }
  printComparison(comparison);
  return comparison.decisions.every(({ decision }) => decision === 'keep');
};

// --- Carry ----------------------------------------------------------------------------------

const carryEvidence = (directory: string, criterion: string, step: Record<string, string>) => {
  const decoded = Schema.decodeUnknownResult(Carried, { errors: 'all' })(step);
  if (Result.isFailure(decoded)) return refuse(String(decoded.failure));
  if (!gitObject(`${decoded.success.revision}^{commit}`))
    refuse(`${decoded.success.revision} is not in this checkout; fetch it`);
  const reviewed = reviewEvidence(directory);
  const chosen = reviewed.filter((one) => one.criterion === criterion);
  if (chosen.length === 0) refuse(`no record of ${criterion}`);
  if (chosen.some(({ problems }) => problems.length > 0))
    refuse(`${criterion} is not reusable; run just evidence review ${directory}`);
  const path = join(directory, RECORDS);
  const before = readFileSync(path, 'utf8');
  const { records } = readJson(path, Bundle);
  // Only `carried` grows: the revision, time and proof stay those of the run.
  writeJson(path, {
    version: VERSION,
    records: records.map((value, index) => {
      const { record } = reviewed[index];
      return record && 'carried' in record && record.criterion === criterion
        ? { ...record, carried: [...record.carried, decoded.success] }
        : value;
    }),
  });
  try {
    refusePrivate(directory, [RECORDS]);
  } catch (error) {
    writeFileSync(path, before);
    throw error;
  }
};

const USAGE = `usage: just evidence export <entries.json> <new directory>
       just evidence review <directory>
       just evidence compare <directory> [<candidate>] [--recheck <criterion>=<reason>]...
       just evidence carry <directory> <criterion> <full revision> <owner> <reason>`;

const show = (directory: string) => {
  const reviewed = reviewEvidence(directory);
  for (const one of reviewed) print(one);
  return reviewed.every(({ problems }) => problems.length === 0);
};

/** Returns the exit code: 0, 1 when a reviewed record is not reusable, or is to be rechecked, or 2 for a wrong command. */
const main = ([command, ...args]: ReadonlyArray<string>): number => {
  if (command === 'export' && args.length === 2) {
    exportEvidence(args[0], args[1]);
    // Exporting a failed or unrun check is a success.
    show(args[1]);
    return 0;
  }
  if (command === 'review' && args.length === 1) return show(args[0]) ? 0 : 1;
  if (command === 'compare') return compareRecords(args) ? 0 : 1;
  if (command === 'carry' && args.length === 5) {
    carryEvidence(args[0], args[1], { revision: args[2], owner: args[3], reason: args[4] });
    show(args[0]);
    return 0;
  }
  console.error(USAGE);
  return 2;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.error(`evidence: ${error.message}`);
    process.exitCode = 2;
  }
}
