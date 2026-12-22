#!/usr/bin/env node
// Compares two android-profile reports of two revisions taken on the same target, mode, runs and warmup. Prints each
// report's median, as android-profile computed it, beside the noise between runs: the larger interquartile range of
// the two reports' samples. It names no winner; the android-profile skill says why.
import { readFileSync } from 'node:fs';

type Report = {
  workload: string;
  kind: string;
  target: string;
  /** Reports from before the emulator could use the host's GPU have none. */
  renderer?: string;
  device: string;
  os: string;
  mode: string;
  revision: string;
  dirty: boolean;
  warmup: number;
  runs: number;
  missing: number;
  samplesMs: ReadonlyArray<number | null>;
  medianMs: number | null;
};

const fail = (message: string): never => {
  console.error(`android-profile-compare: ${message}`);
  process.exit(1);
};

const read = (path: string): Report => {
  try {
    const report = JSON.parse(readFileSync(path, 'utf8')) as Report;
    const renderer = report.renderer ?? (report.target === 'emulator' ? 'software' : 'device');
    return { ...report, renderer };
  } catch (error) {
    return fail(`${path}: ${(error as Error).message}`);
  }
};

/** The q-quantile of sorted samples, interpolating between the two nearest. */
const quantile = (sorted: ReadonlyArray<number>, q: number) => {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
};

/** The report's median and the spread of its samples; only conclusive reports reach this. */
const summary = (report: Report) => {
  const sorted = report.samplesMs.filter((sample) => sample !== null).sort((a, b) => a - b);
  return {
    median: report.medianMs ?? fail(`the report of ${report.revision} has no median`),
    iqr: quantile(sorted, 0.75) - quantile(sorted, 0.25),
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
};

const [basePath, candidatePath] = process.argv.slice(2);
if (!basePath || !candidatePath) fail('usage: profile-compare.ts BASE CANDIDATE');
const base = read(basePath);
const candidate = read(candidatePath);

for (const report of [base, candidate]) {
  if (report.missing !== 0 || report.samplesMs.includes(null))
    fail(`the report of ${report.revision} has a missing sample; the comparison is inconclusive`);
}

const keys = ['target', 'renderer', 'device', 'os', 'mode', 'runs', 'warmup', 'workload'] as const;
const differ = keys.filter((key) => base[key] !== candidate[key]);
if (differ.length > 0) {
  const listed = differ.map((key) => `${key} (${base[key]} / ${candidate[key]})`).join(', ');
  fail(`the reports differ in ${listed}; profile both the same way`);
}

const line = (name: string, report: Report) => {
  const { median, iqr, min, max } = summary(report);
  const revision = `${report.revision.slice(0, 12)}${report.dirty ? '+dirty' : ''}`;
  return `${name.padEnd(10)} ${revision}  median ${median} ms  IQR ${iqr} ms  range ${min}-${max} ms`;
};

console.log(
  `${base.mode} build, ${base.runs} runs after ${base.warmup} warmup, on ${base.device} (${base.target}, ${base.kind})`,
);
console.log(line('base', base));
console.log(line('candidate', candidate));
const [b, c] = [summary(base), summary(candidate)];
const delta = c.median - b.median;
const sign = delta > 0 ? '+' : '';
const percent = ((delta / b.median) * 100).toFixed(1);
const noise = Math.max(b.iqr, c.iqr);
console.log(
  `difference ${sign}${delta} ms (${sign}${percent}%), noise between runs ${noise} ms (the larger IQR)`,
);
