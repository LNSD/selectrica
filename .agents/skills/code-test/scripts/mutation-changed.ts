#!/usr/bin/env node
// Mutates only the production files changed between two commits, report-only: `just test-mutation-changed BASE [HEAD]`.
// Every run mutates from scratch and writes to a directory of its own, so it neither reads nor replaces the full
// run's report and incremental results in .expo/mutation/.
// Exit status: 0 when mutants were tested, survivors or not; 1 when the run failed; 2 for a wrong invocation;
// 3 when there was nothing to test, which says nothing about coverage.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { parseArgs } from 'node:util';
import config from '../../../../stryker.config.mjs';

type Outcome = 'running' | 'tested' | 'no applicable targets' | 'no testable mutants' | 'failed';

// The parts of Stryker's JSON report read here.
interface MutationReport {
  files: Record<
    string,
    {
      mutants: {
        status: string;
        mutatorName: string;
        replacement?: string;
        coveredBy?: string[];
        location: { start: { line: number } };
      }[];
    }
  >;
  testFiles?: Record<string, { tests: { id: string }[] }>;
}

interface FileResult {
  // Mutants by Stryker status, such as Killed, Survived, NoCoverage, Timeout or Ignored.
  mutants: Record<string, number>;
  // The test files that ran the file's mutants, by Vitest project.
  coveredBy: { logic: string[]; mobile: string[] };
}

// The contract of run.json.
interface Run {
  outcome: Outcome;
  base: string;
  // The diff starts here, so commits that only the base has are not counted as changes.
  mergeBase: string;
  head: string;
  started: string;
  durationMs?: number;
  selected: { path: string; reason: string }[];
  excluded: { path: string; reason: string }[];
  results?: Record<string, FileResult>;
  report?: string;
  error?: string;
}

// A declaration, so TypeScript knows that nothing after a call to it runs.
function refuse(message: string): never {
  console.error(`test-mutation-changed: ${message}`);
  process.exit(2);
}
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
const commit = (revision: string): string => {
  try {
    return git(
      'rev-parse',
      '--verify',
      '--quiet',
      '--end-of-options',
      `${revision}^{commit}`,
    ).trim();
  } catch {
    return refuse(`${revision} is not a commit in this checkout`);
  }
};

// Why a path is not mutated, or undefined for production code. The full run mutates the test-*.ts helpers too.
const exclusion = (path: string): string | undefined => {
  if (/\.test\.tsx?$|^test\/|^src\/.*\/test-[^/]+\.tsx?$/.test(path)) return 'test or test helper';
  const patterns: string[] = config.mutate ?? [];
  const mutated =
    patterns.some((pattern) => !pattern.startsWith('!') && matchesGlob(path, pattern)) &&
    !patterns.some((pattern) => pattern.startsWith('!') && matchesGlob(path, pattern.slice(1)));
  return mutated && !path.endsWith('.d.ts') ? undefined : 'not production TypeScript under src/';
};

// The counts and covering tests of each path, and a line for each of its mutants that no test caught.
const summarize = (report: MutationReport, paths: string[]) => {
  const testFileOf = new Map(
    Object.entries(report.testFiles ?? {}).flatMap(([file, { tests }]) =>
      tests.map((test) => [test.id, file] as const),
    ),
  );
  const results: Record<string, FileResult> = {};
  const survivors: string[] = [];
  for (const path of paths) {
    const mutants: Record<string, number> = {};
    const covering = new Set<string>();
    for (const mutant of report.files[path]?.mutants ?? []) {
      mutants[mutant.status] = (mutants[mutant.status] ?? 0) + 1;
      for (const id of mutant.coveredBy ?? []) covering.add(testFileOf.get(id) ?? id);
      if (mutant.status === 'Survived' || mutant.status === 'NoCoverage')
        survivors.push(
          `${mutant.status} ${path}:${mutant.location.start.line} ${mutant.mutatorName} ${mutant.replacement ?? ''}`,
        );
    }
    const files = [...covering].sort();
    const mobile = files.filter((file) => file.startsWith('test/mobile/'));
    const logic = files.filter((file) => !file.startsWith('test/mobile/'));
    results[path] = { mutants, coveredBy: { logic, mobile } };
  }
  return { results, survivors };
};

const usage = 'usage: just test-mutation-changed BASE [HEAD] [--also FILE]... [--concurrency N]';
const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { also: { type: 'string', multiple: true }, concurrency: { type: 'string' } },
    });
  } catch (error) {
    return refuse(`${(error as Error).message}\n${usage}`);
  }
})();
const [baseName, headName = 'HEAD', ...rest] = positionals;
if (baseName === undefined || rest.length > 0) refuse(usage);
if (values.concurrency !== undefined && !/^[1-9]\d*$/.test(values.concurrency))
  refuse('--concurrency takes a positive number');

const base = commit(baseName);
const head = commit(headName);
// Stryker mutates the files on disk, so they must be the head's.
if (head !== commit('HEAD')) refuse(`${headName} is not checked out; check it out first`);
if (git('status', '--porcelain') !== '')
  refuse('the worktree has uncommitted changes, so a result would not belong to a commit');
const mergeBase = (() => {
  try {
    return git('merge-base', base, head).trim();
  } catch {
    return refuse(`${baseName} and ${headName} share no history; a shallow clone may lack it`);
  }
})();

const run: Run = {
  outcome: 'running',
  base,
  mergeBase,
  head,
  started: new Date().toISOString(),
  selected: [],
  excluded: [],
};
const fields = git('diff', '--name-status', '--find-renames', '-z', mergeBase, head).split('\0');
for (let i = 0; i + 1 < fields.length; ) {
  const status = (fields[i++] as string).charAt(0);
  const from = fields[i++] as string;
  const path = status === 'R' ? (fields[i++] as string) : from;
  const change = { A: 'added', D: 'deleted', R: `renamed from ${from}` }[status] ?? 'modified';
  const reason = exclusion(path);
  if (reason !== undefined) run.excluded.push({ path, reason: `${change}; ${reason}` });
  else if (status === 'D') run.excluded.push({ path, reason: 'deleted; nothing left to mutate' });
  else run.selected.push({ path, reason: change });
}
for (const path of values.also ?? []) {
  if (git('ls-files', '--', `:(literal)${path}`).trim() !== path)
    refuse(`--also ${path} is not a tracked file, as a path from the repository root`);
  const reason = exclusion(path);
  if (reason !== undefined) refuse(`--also ${path}: ${reason}`);
  if (!run.selected.some((file) => file.path === path))
    run.selected.push({ path, reason: 'named with --also' });
}

const output = `.expo/mutation/changed/${mergeBase.slice(0, 12)}..${head.slice(0, 12)}`;
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const startedMs = performance.now();
const save = (outcome: Outcome) => {
  run.outcome = outcome;
  if (outcome !== 'running') run.durationMs = Math.round(performance.now() - startedMs);
  writeFileSync(`${output}/run.json`, `${JSON.stringify(run, null, 2)}\n`);
};
const finish = (outcome: Outcome, exitCode: number) => {
  save(outcome);
  const seconds = ((run.durationMs ?? 0) / 1000).toFixed(1);
  console.log(`\ntest-mutation-changed: ${outcome} in ${seconds}s; see ${output}/run.json`);
  process.exitCode = exitCode;
};

console.log(`Changes from ${mergeBase} to ${head}`);
for (const { path, reason } of run.selected) console.log(`  mutate  ${path} (${reason})`);
for (const { path, reason } of run.excluded) console.log(`  skip    ${path} (${reason})`);

// Runs Stryker on the selected files and reads its report.
const mutate = (): MutationReport => {
  const settings = {
    ...config,
    mutate: run.selected.map((file) => file.path),
    incremental: false,
    tempDirName: `${output}/tmp`,
    jsonReporter: { fileName: `${output}/report.json` },
    htmlReporter: { fileName: `${output}/report.html` },
    ...(values.concurrency === undefined ? {} : { concurrency: Number(values.concurrency) }),
  };
  writeFileSync(`${output}/stryker.config.json`, `${JSON.stringify(settings, null, 2)}\n`);
  // Started as the full run is: the screen tests do not load without the environment `pnpm exec` sets.
  execFileSync('pnpm', ['exec', 'stryker', 'run', `${output}/stryker.config.json`], {
    stdio: 'inherit',
  });
  return JSON.parse(readFileSync(`${output}/report.json`, 'utf8'));
};

if (run.selected.length === 0) {
  finish('no applicable targets', 3);
} else {
  // A run that is killed leaves "running" behind, never a result.
  save('running');
  let report: MutationReport | undefined;
  try {
    report = mutate();
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error);
    console.error(run.error);
    finish('failed', 1);
  }
  if (report !== undefined) {
    const { results, survivors } = summarize(
      report,
      run.selected.map((file) => file.path),
    );
    run.report = `${output}/report.json`;
    run.results = results;
    for (const survivor of survivors) console.log(survivor);
    for (const [path, { mutants, coveredBy }] of Object.entries(results)) {
      const counts = Object.entries(mutants).map(([status, count]) => `${count} ${status}`);
      console.log(
        `${path}: ${counts.join(', ') || 'no mutants'}; covered by ${coveredBy.logic.length} logic and ${coveredBy.mobile.length} mobile test files`,
      );
    }
    const tested = Object.values(results).some(({ mutants }) =>
      Object.keys(mutants).some((status) => status !== 'Ignored'),
    );
    if (tested) finish('tested', 0);
    else finish('no testable mutants', 3);
  }
}
