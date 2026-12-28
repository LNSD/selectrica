#!/usr/bin/env node
// Turns a snapshot from collect.ts into an aggregate report. It reads two files and nothing else, so the same
// snapshot always gives the same report.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  type CheckRow,
  isProduction,
  lengthOf,
  type Merge,
  ms,
  type Observation,
  type Snapshot,
  union,
  within,
} from './snapshot.ts';

type Rollout = {
  name: string;
  at: string | null;
  evidence: string;
  /** False for a date worth noting that does not divide the merges. */
  cohort?: boolean;
};

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: { json: { type: 'string' }, 'follow-up-hours': { type: 'string', default: '24,168' } },
});
const [input] = positionals;
if (!input) {
  console.error('delivery-report: name a snapshot written by delivery-collect');
  process.exit(1);
}
const snapshot: Snapshot = JSON.parse(readFileSync(input, 'utf8'));
if (snapshot.version !== 2) {
  console.error(
    `delivery-report: ${input} has version ${snapshot.version}, not 2: collect it again`,
  );
  process.exit(1);
}
const rollouts: Rollout[] = JSON.parse(
  readFileSync(join(import.meta.dirname, '../rollouts.json'), 'utf8'),
);
for (const { name, at } of rollouts)
  if (at !== null && Number.isNaN(ms(at))) {
    console.error(`delivery-report: rollouts.json dates ${name} with "${at}", which is not a time`);
    process.exit(1);
  }
const followUps = flags['follow-up-hours'].split(',').map(Number);
if (followUps.some((hours) => !(hours > 0))) {
  console.error('delivery-report: --follow-up-hours needs hours, such as 24,168');
  process.exit(1);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const iso = (time: number) => new Date(time).toISOString();
const minutes = (value: number) => Math.round(value / 6000) / 10;

// --- Groups -------------------------------------------------------------------------------------------------

const scopeOf = (files: readonly string[]) => {
  const app = files.filter(isProduction);
  if (app.some((file) => /^(?:src\/(?:app|design)|assets)\//.test(file))) return 'screens';
  if (app.some((file) => file.startsWith('src/'))) return 'client and services';
  if (app.length > 0) return 'app setup and dependencies';
  if (files.every((file) => /^docs\/|\.md$/.test(file))) return 'documents';
  if (files.every((file) => /^test\/|\.test\.tsx?$/.test(file))) return 'tests only';
  return 'tooling';
};

const deviceOf = (merge: Merge) => {
  if (merge.deviceStated) return 'device check stated';
  return merge.leases.length > 0 || merge.runs.some((run) => run.usedAndroid)
    ? 'device used, not stated'
    : 'no device';
};

/** The rollout a merge's whole life fell under. One that a rollout interrupted belongs to neither side. */
const cohortOf = (merge: Merge) => {
  const start = Math.min(ms(merge.openedAt), ...merge.runs.map((run) => ms(run.createdAt)));
  const steps = rollouts.flatMap(({ name, at, cohort }) =>
    at && cohort !== false ? [{ name, at: ms(at) }] : [],
  );
  const nameAt = (time: number) => steps.findLast(({ at }) => at <= time)?.name ?? 'before';
  const [first, last] = [nameAt(start), nameAt(ms(merge.mergedAt))];
  return first === last ? first : 'interrupted by a rollout';
};

// --- One merge ----------------------------------------------------------------------------------------------

const covered = (from: number, to: number) =>
  snapshot.runnerCoverage.some((span) => ms(span.from) <= from && ms(span.to) >= to);

const measure = (merge: Merge) => {
  const opened = ms(merge.openedAt);
  const merged = ms(merge.mergedAt);
  const start = Math.min(...merge.runs.map((run) => ms(run.createdAt)));
  const finished = merge.runs.flatMap((run) =>
    run.startedAt && run.completedAt
      ? [{ run, at: [ms(run.startedAt), ms(run.completedAt)] as const }]
      : [],
  );
  const active = union(finished.map(({ at }) => at));
  const activeBefore = within(active, [start, merged]);
  const waits = merge.runs.flatMap((run) =>
    run.startedAt ? [[ms(run.createdAt), ms(run.startedAt)] as const] : [],
  );
  const waited = union(waits);
  // Time in the queue while another run of the same issue was active delays nobody by itself.
  const waitedAlone = lengthOf(waited) - lengthOf(waited.flatMap((span) => within(active, span)));
  const gaps: [number, number][] = [];
  let from = start;
  for (const [a, b] of activeBefore) {
    if (a > from) gaps.push([from, a]);
    from = Math.max(from, b);
  }
  if (merged > from) gaps.push([from, merged]);
  const longest = gaps.reduce<[number, number]>(
    (a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a),
    [0, 0],
  );

  const withTools = finished.flatMap(({ run }) => (run.tools ? [run.tools] : []));
  const runsWithoutTools = finished.length - withTools.length;
  const toolMinutes = (figure: 'sumMs' | 'unionMs') =>
    runsWithoutTools === 0
      ? minutes(withTools.reduce((sum, tools) => sum + tools[figure], 0))
      : null;

  const unrecorded = merge.runs.filter((run) => run.usedAndroid && !run.leased).length;
  const recorded = merge.leases.reduce((sum, { heldMs }) => sum + heldMs, 0);
  const deviceComplete =
    covered(start, Math.max(merged, ...active.map(([, to]) => to))) &&
    unrecorded === 0 &&
    // A run whose commands are unknown may have used an emulator.
    runsWithoutTools === 0;
  const leaseWaits = merge.leases.map(({ waitedMs }) => waitedMs);

  const usage = merge.runs.flatMap((run) => run.usage ?? []);
  const tokens = (kind: 'input' | 'output' | 'cacheRead' | 'cacheWrite') =>
    usage.reduce((sum, entry) => sum + entry[kind], 0);
  const startedWithoutUsage = merge.runs.filter(
    (run) => run.startedAt && run.usage === null,
  ).length;
  /** What is recorded is only part of the tokens when a run that started reported none. */
  const whole = (kind: Parameters<typeof tokens>[0]) =>
    startedWithoutUsage === 0 ? tokens(kind) : null;

  return {
    pr: merge.pr,
    cohort: cohortOf(merge),
    scope: scopeOf(merge.files),
    device: deviceOf(merge),
    runs: merge.runs.length,
    testerRuns: merge.runs.filter((run) => run.role === 'Tester').length,
    openToMerge: minutes(merged - opened),
    firstRunToMerge: minutes(merged - start),
    agentSum: minutes(finished.reduce((sum, { at }) => sum + at[1] - at[0], 0)),
    agentWall: minutes(lengthOf(active)),
    agentAfterMerge: minutes(
      finished.reduce((sum, { at }) => sum + lengthOf(within([at], [merged, Infinity])), 0),
    ),
    noAgent: minutes(lengthOf(gaps)),
    noAgentWhileOpen: minutes(lengthOf(within(gaps, [opened, merged]))),
    longestGap: minutes(longest[1] - longest[0]),
    longestGapAt: longest[1] > 0 ? { from: iso(longest[0]), to: iso(longest[1]) } : null,
    queueSum: minutes(lengthOf(waits)),
    queueAlone: minutes(waitedAlone),
    toolSum: toolMinutes('sumMs'),
    toolWall: toolMinutes('unionMs'),
    slotRecorded: minutes(recorded),
    slot: deviceComplete ? minutes(recorded) : null,
    slotQueue:
      deviceComplete && !leaseWaits.includes(null)
        ? minutes(leaseWaits.reduce((sum: number, wait) => sum + (wait ?? 0), 0))
        : null,
    input: whole('input'),
    inputRecorded: tokens('input'),
    output: whole('output'),
    outputRecorded: tokens('output'),
    cacheRead: whole('cacheRead'),
    cacheReadRecorded: tokens('cacheRead'),
    cacheWrite: whole('cacheWrite'),
    cacheWriteRecorded: tokens('cacheWrite'),
    unfinishedRuns: merge.runs.length - finished.length,
    startedWithoutUsage,
    neverStarted: merge.runs.filter((run) => !run.startedAt).length,
    runsWithoutTools,
    toolCallsWithoutEnd: withTools.reduce((sum, tools) => sum + tools.unfinished, 0),
    androidRunsWithoutLease: unrecorded,
  };
};

const measured = snapshot.merges.map(measure);
type Row = (typeof measured)[number];
/** The figures of a row whose value fits, so that one that can be missing is never added up as zero. */
type FigureOf<Value> = { [Key in keyof Row]: Row[Key] extends Value ? Key : never }[keyof Row];
type Complete = FigureOf<number>;
type Figure = FigureOf<number | null>;

type Stop = { prs: number[]; from: number; to: number };

/** Merges that stood still at the same time share one cause, and are not independent samples of it. */
const sharedStops = (rows: readonly Row[]): Stop[] => {
  const gaps = rows
    .flatMap(({ pr, longestGapAt }) =>
      longestGapAt ? [{ pr, from: ms(longestGapAt.from), to: ms(longestGapAt.to) }] : [],
    )
    .filter(({ from, to }) => to - from >= HOUR)
    .sort((a, b) => a.from - b.from);
  const stops: Stop[] = [];
  for (const { pr, from, to } of gaps) {
    // The same stop, not two that happen to touch: most of either gap has to lie inside the other.
    const stop = stops.find(
      (s) =>
        Math.min(s.to, to) - Math.max(s.from, from) >= 0.8 * Math.max(s.to - s.from, to - from),
    );
    if (stop) {
      stop.prs.push(pr);
      stop.from = Math.max(stop.from, from);
      stop.to = Math.min(stop.to, to);
    } else stops.push({ prs: [pr], from, to });
  }
  return stops.filter(({ prs }) => prs.length > 1);
};

/** What came back within a window after the merge. Null when no merge is old enough to have had the whole window. */
const followUpOf = (cohort: string, merges: readonly Merge[], hours: number) => {
  const windowEnd = (merge: Merge) => ms(merge.mergedAt) + hours * HOUR;
  const followed = merges.filter((merge) => windowEnd(merge) <= ms(snapshot.asOf));
  const cameBack = (times: (merge: Merge) => string[]) =>
    followed.length === 0
      ? null
      : followed.filter((merge) => times(merge).some((at) => ms(at) <= windowEnd(merge))).length;
  return {
    cohort,
    hours,
    followed: followed.length,
    tooRecent: merges.length - followed.length,
    reopened: cameBack((merge) => merge.reopenedAt),
    anotherPull: cameBack((merge) => merge.followUpMergedAt),
    bugReports: cameBack((merge) => merge.bugCandidatesAt),
  };
};

// --- Repeats ------------------------------------------------------------------------------------------------

const PASSING = new Set(['PASS', 'ADEQUATE', 'APPROVE', 'passed']);
const sameRevision = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);
const productionAt = (revision: string) =>
  Object.entries(snapshot.production).find(([known]) => sameRevision(known, revision))?.[1] ?? null;

// There is no `avoidable` here: neither a verdict as a whole nor a plan row says that a repeat checked nothing new.
// The checks that a verdict lists do, in `checksIn`.
type Kind = 'first' | 'justified' | 'unclear';

/** Why a result was observed again. It judges from revisions alone, so `unclear` is a real answer. */
const classify = (
  now: Observation,
  before: Observation | undefined,
): { kind: Kind; why: string } => {
  if (!before) return { kind: 'first', why: 'first result' };
  if (!PASSING.has(before.result))
    return { kind: 'justified', why: 'the result before it did not pass' };
  if (sameRevision(now.head, before.head)) {
    if (!now.base || !before.base)
      return { kind: 'unclear', why: 'same head, a base not recorded' };
    if (!sameRevision(now.base, before.base))
      return { kind: 'unclear', why: 'same head, another base' };
    return now.result === before.result
      ? { kind: 'unclear', why: 'it had passed on the same head and base' }
      : { kind: 'unclear', why: 'same head and base, but the result changed' };
  }
  const [a, b] = [productionAt(before.head), productionAt(now.head)];
  if (a === null || b === null) return { kind: 'unclear', why: 'a revision is not available' };
  return a === b
    ? { kind: 'unclear', why: 'new head, same production files' }
    : { kind: 'justified', why: 'production files changed' };
};

const repeatsOf = (merge: Merge) => {
  const latest = new Map<string, Observation>();
  const seen = new Set<string>();
  return merge.observations.flatMap((observation) => {
    const key = `${observation.source} ${observation.role} ${observation.criterion}`;
    const { head, base, result, runId, source } = observation;
    const before = latest.get(key);
    // One run that posts its verdict twice observed it once. A plan row that names the revision and result of an
    // earlier row carries that observation forward.
    const once =
      source === 'verdict' && runId
        ? `${key} ${runId} ${head}`
        : `${key} ${head.slice(0, 7)} ${base?.slice(0, 7)} ${result}`;
    if (seen.has(once)) return [];
    seen.add(once);
    latest.set(key, observation);
    return [
      { pr: merge.pr, source, criterion: observation.criterion, ...classify(observation, before) },
    ];
  });
};

type CheckKind = Kind | 'avoidable' | 'carried';
type Judged = { kind: CheckKind; why: string };
/** A check that a verdict lists, with the verdict it is from. */
type Listed = CheckRow & { verdict: Observation; twice: boolean };

const nameOf = ({ check }: CheckRow) =>
  check
    .toLowerCase()
    .replace(/[\s`*]+/g, ' ')
    .trim();
const samePair = (a: Observation, b: Observation) => a.head === b.head && a.base === b.base;

/** Whether a check was needed again. It is avoidable only when the records leave no other reading. */
const judgeCheck = ({ said, verdict, twice }: Listed, earlier: readonly Listed[]): Judged => {
  const unclear = (why: string): Judged => ({ kind: 'unclear', why });
  if (!said) return unclear('the row is incomplete');
  if (twice) return unclear('the verdict lists this check twice');
  if (said.execution === 'carried') return { kind: 'carried', why: 'evidence carried forward' };
  const before = earlier.findLast((row) => row.said?.execution !== 'carried');
  if (said.reason === 'first')
    return before
      ? unclear('called the first run, but an earlier one is recorded')
      : { kind: 'first', why: 'first run' };
  if (said.reason !== 'none') return { kind: 'justified', why: `reason given: ${said.reason}` };
  if (!before) return unclear('no reason, and no earlier run is recorded');
  if (!before.said) return unclear('no reason, and the row of the earlier run is incomplete');
  if (before.twice) return unclear('no reason, and the earlier verdict lists this check twice');
  if (!samePair(verdict, before.verdict)) return unclear('no reason, but another head or base');
  if (before.said.result !== 'passed')
    return { kind: 'justified', why: 'the run before it did not pass' };
  if (said.result !== 'passed') return unclear('no reason, but the result changed');
  if (said.level !== before.said.level) return unclear('no reason, but another level');
  if (!verdict.runId || !before.verdict.runId)
    return unclear('no reason, but the two runs cannot be told apart');
  return { kind: 'avoidable', why: 'it had passed on the same head and base, with no reason' };
};

/** Every check that the verdicts of a merge list, judged against the runs before it, whichever gate ran them. */
const checksIn = (merge: Merge) => {
  const listed: Listed[] = [];
  const seen = new Set<string>();
  return merge.observations.flatMap((verdict) => {
    // One run that posts its verdict twice executed its checks once.
    const once = `${verdict.role} ${verdict.runId ?? verdict.at} ${verdict.head} ${verdict.base}`;
    if (!verdict.checks || seen.has(once)) return [];
    seen.add(once);
    const names = verdict.checks.map(nameOf);
    const rows = verdict.checks.map(
      (row): Listed => ({
        ...row,
        verdict,
        twice: names.filter((name) => name === nameOf(row)).length > 1,
      }),
    );
    const judged = rows.map((row) => ({
      pr: merge.pr,
      gate: verdict.criterion,
      check: row.check,
      ...judgeCheck(
        row,
        listed.filter((one) => nameOf(one) === nameOf(row)),
      ),
    }));
    listed.push(...rows);
    return judged;
  });
};

// --- Statistics ---------------------------------------------------------------------------------------------

const quantile = (sorted: readonly number[], share: number) => {
  const at = (sorted.length - 1) * share;
  const [low = 0, high = low] = [sorted[Math.floor(at)], sorted[Math.ceil(at)]];
  return low + (high - low) * (at - Math.floor(at));
};

/** The ranks whose values hold the true median at least 95% of the time, from the binomial distribution. */
const medianRange = (sorted: readonly number[]) => {
  const n = sorted.length;
  let probability = 0.5 ** n;
  let below = probability;
  let rank = 0;
  while (below <= 0.025) {
    rank++;
    probability *= (n - rank + 1) / rank;
    below += probability;
  }
  return rank === 0 ? null : ([sorted[rank - 1], sorted[n - rank]] as const);
};

const show = (value: number) =>
  value >= 1e6
    ? `${(value / 1e6).toFixed(1)}M`
    : value >= 100
      ? String(Math.round(value))
      : String(Math.round(value * 10) / 10);

const summary = (values: readonly (number | null)[]) => {
  const present = values.filter((value) => value !== null).sort((a, b) => a - b);
  const range = present.length > 0 ? medianRange(present) : null;
  return {
    n: present.length,
    missing: values.length - present.length,
    median: present.length > 0 ? quantile(present, 0.5) : null,
    p90: present.length > 0 ? quantile(present, 0.9) : null,
    range,
  };
};

const lines: string[] = [];
const print = (...text: string[]) => lines.push(...text);
const table = (head: string[], rows: (string | number)[][]) =>
  print(
    '',
    `| ${head.join(' | ')} |`,
    `|${head.map((_, index) => (index === 0 ? '---' : '---:')).join('|')}|`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
    '',
  );

const FIGURES: [Figure, string][] = [
  ['openToMerge', 'Elapsed, PR open to merge'],
  ['firstRunToMerge', 'Elapsed, first run to merge'],
  ['noAgent', 'No agent running, first run to merge (run queue included)'],
  ['noAgentWhileOpen', 'No agent running while the PR was open'],
  ['agentSum', 'Agent time, summed over runs'],
  ['agentWall', 'Agent time, overlapping runs counted once'],
  ['toolSum', 'Tool calls, summed'],
  ['toolWall', 'Tool calls, overlap within a run counted once'],
  ['queueSum', 'Run queue, summed'],
  ['queueAlone', 'Run queue while no other run was active'],
  ['slot', 'Emulator slots held'],
  ['slotQueue', 'Waiting for an emulator slot'],
];
const TOKENS: [Figure, Complete, string][] = [
  ['input', 'inputRecorded', 'Input, uncached'],
  ['cacheWrite', 'cacheWriteRecorded', 'Cache writes'],
  ['cacheRead', 'cacheReadRecorded', 'Cache reads'],
  ['output', 'outputRecorded', 'Output'],
];

const column = (rows: readonly Row[], figure: Figure) => summary(rows.map((row) => row[figure]));
const cells = ({ n, missing, median, p90, range }: ReturnType<typeof summary>) => [
  n,
  missing,
  median === null ? 'missing' : show(median),
  range ? `${show(range[0] ?? 0)} to ${show(range[1] ?? 0)}` : 'too few',
  p90 === null ? 'missing' : show(p90),
];
const groups = <A extends string>(rows: readonly Row[], by: (row: Row) => A) =>
  [...Map.groupBy(rows, by)].sort(([a], [b]) => a.localeCompare(b));
const sum = (rows: readonly Row[], figure: Complete) =>
  rows.reduce((total, row) => total + row[figure], 0);

print(
  '# Delivery report',
  '',
  `Merged ${snapshot.since} to ${snapshot.until}, as known at ${snapshot.asOf}.`,
  `${measured.length} merges: ${measured.map(({ pr }) => `#${pr}`).join(', ')}.`,
  snapshot.excluded.length > 0
    ? `Left out: ${snapshot.excluded.map(({ pr, reason }) => `#${pr} (${reason})`).join(', ')}.`
    : 'None left out.',
  '',
  '## Time per merge, in minutes',
);
table(
  ['Figure', 'n', 'Missing', 'Median', '95% range of the median', 'p90'],
  FIGURES.map(([figure, label]) => [label, ...cells(column(measured, figure))]),
);

for (const [title, by] of [
  ['Cohort', (row: Row) => row.cohort],
  ['Device requirement', (row: Row) => row.device],
  ['Change scope', (row: Row) => row.scope],
] as const) {
  print(`## By ${title.toLowerCase()}, median / p90 in minutes`);
  const pair = (rows: readonly Row[], figure: Figure) => {
    const { n, median, p90 } = column(rows, figure);
    if (median === null || p90 === null) return 'missing';
    return `${show(median)} / ${show(p90)}${n < rows.length ? ` (n ${n})` : ''}`;
  };
  table(
    [
      title,
      'Merges',
      'Open to merge',
      'No agent',
      'Agent summed',
      'Queue alone',
      'Slots held',
      'Output tokens',
    ],
    groups(measured, by).map(([name, rows]) => [
      name,
      rows.length,
      ...(['openToMerge', 'noAgent', 'agentSum', 'queueAlone', 'slot', 'output'] as const).map(
        (figure) => pair(rows, figure),
      ),
    ]),
  );
}
print('A p90 of a group under 10 merges is close to its largest value.', '', '## Rollouts', '');
for (const { name, at, evidence } of rollouts) print(`- ${name}: ${at ?? 'not yet'}. ${evidence}`);

print('', '## Tokens per merge');
table(
  ['Category', 'n', 'Missing', 'Median', '95% range of the median', 'p90', 'Total recorded'],
  TOKENS.map(([figure, recorded, label]) => [
    label,
    ...cells(column(measured, figure)),
    show(sum(measured, recorded)),
  ]),
);
const unpriced = snapshot.merges.reduce((total, { price }) => total + price.unpricedTokens, 0);
const ticks = snapshot.merges.reduce((total, { price }) => total + price.ticks, 0);
print(
  unpriced > 0
    ? `Cost: unknown. ${show(unpriced)} tokens have no price${ticks > 0 ? `, and the rest cost ${ticks} ticks` : ''}. They are not free.`
    : `Cost: ${ticks} ticks.`,
  `A merge counts as missing when a run started and reported no usage: ${measured.filter((row) => row.startedWithoutUsage > 0).length} merges, ${sum(measured, 'startedWithoutUsage')} runs. The totals leave those runs out, so they are lower bounds.`,
  snapshot.merges.some((merge) => merge.sharesIssue)
    ? `Prices are kept per issue, so those of ${snapshot.merges.flatMap((merge) => (merge.sharesIssue ? [`#${merge.pr}`] : [])).join(', ')} also cover another merge of the same issue.`
    : '',
  '',
  '## Repeated checks',
  '',
  'Justified means that the result before it did not pass or that production files changed. It does not show that the',
  'change could affect that check, so it is an upper bound. Unclear needs a record of what the check depends on.',
  'Whether a repeat was avoidable shows only in the checks that a verdict lists, in the last table.',
);

const repeats = snapshot.merges.flatMap(repeatsOf);
for (const [source, title] of [
  ['verdict', 'Verdicts by gate'],
  ['plan', 'Verification plan rows by criterion'],
] as const) {
  const own = repeats.filter((repeat) => repeat.source === source);
  print('', `### ${title}`);
  if (own.length === 0) {
    print('', 'Missing: no merge in this period recorded any.');
    continue;
  }
  const rows =
    source === 'verdict'
      ? [...Map.groupBy(own, ({ criterion }) => criterion)]
      : ([['every criterion', own]] as [string, typeof own][]);
  const count = (list: typeof own, kind: Kind) =>
    list.filter((repeat) => repeat.kind === kind).length;
  table(
    ['Check', 'First', 'Justified', 'Unclear'],
    rows.map(([name, list]) => [
      name,
      ...(['first', 'justified', 'unclear'] as const).map((kind) => count(list, kind)),
    ]),
  );
  for (const [why, list] of Map.groupBy(
    own.filter(({ kind }) => kind !== 'first'),
    ({ kind, why }) => `${kind}: ${why}`,
  ))
    print(`- ${why}: ${list.length} (${[...new Set(list.map(({ pr }) => `#${pr}`))].join(', ')})`);
}
const withPlan = snapshot.merges.filter((m) =>
  m.observations.some((o) => o.source === 'plan'),
).length;
print(
  '',
  `Merges with verification plan rows: ${withPlan} of ${measured.length}. The rest have no record by criterion.`,
);

print('', '### Checks that each verdict lists');
const verdictsOf = (merge: Merge) => merge.observations.filter((o) => o.source === 'verdict');
const recording = snapshot.merges.filter((m) => verdictsOf(m).some((o) => o.checks !== null));
const unrecorded = snapshot.merges.filter((m) => !recording.includes(m));
const checks = recording.flatMap(checksIn);
if (recording.length > 0) {
  const silent = recording.flatMap(verdictsOf).filter((o) => o.checks === null).length;
  const kinds = ['first', 'carried', 'justified', 'unclear', 'avoidable'] as const;
  table(
    ['Gate', 'First', 'Carried forward', 'Justified', 'Unclear', 'Avoidable'],
    [...Map.groupBy(checks, ({ gate }) => gate)].map(([gate, list]) => [
      gate,
      ...kinds.map((kind) => list.filter((check) => check.kind === kind).length),
    ]),
  );
  for (const [why, list] of Map.groupBy(
    checks.filter(({ kind }) => kind !== 'first' && kind !== 'carried'),
    ({ kind, why }) => `${kind}: ${why}`,
  ))
    print(`- ${why}: ${list.length} (${[...new Set(list.map(({ pr }) => `#${pr}`))].join(', ')})`);
  print(
    '',
    `From ${recording.length} of ${measured.length} merges. The avoidable count is a lower bound, because a check whose name changed between verdicts is not matched. Verdicts of these merges that list no checks: ${silent}.`,
  );
}
if (unrecorded.length > 0)
  print(
    '',
    `Avoidable is missing, not zero, for ${unrecorded.length} of ${measured.length} merges, because none of their verdicts lists its checks: ${unrecorded.map(({ pr }) => `#${pr}`).join(', ')}.`,
  );

print('', '## Defects', '', '### Found before the merge');
const found = (rows: readonly Merge[], criterion: string, result: string) =>
  rows.reduce(
    (total, m) =>
      total +
      new Set(
        m.observations
          .filter((o) => o.source === 'verdict' && o.criterion === criterion && o.result === result)
          .map((o) => o.runId ?? o.at),
      ).size,
    0,
  );
const cohorts = [...Map.groupBy(snapshot.merges, cohortOf)].sort(([a], [b]) => a.localeCompare(b));
table(
  ['Cohort', 'Merges', 'Tester FAIL', 'Coverage GAPS', 'Verifier CHANGES', 'Critic CHANGES'],
  cohorts.map(([name, rows]) => [
    name,
    rows.length,
    found(rows, 'functional acceptance', 'FAIL'),
    found(rows, 'regression coverage', 'GAPS'),
    found(rows, 'correctness review', 'CHANGES'),
    found(rows, 'quality review', 'CHANGES'),
  ]),
);
const afterMerge = cohorts.flatMap(([name, rows]) =>
  followUps.map((hours) => followUpOf(name, rows, hours)),
);
print('### After the merge, over equal windows');
table(
  [
    'Cohort and window',
    'Merges followed that long',
    'Too recent',
    'Reopened',
    'Another PR on the issue',
    'Bug reports to confirm',
  ],
  afterMerge.map((row) => [
    `${row.cohort}, ${row.hours} h`,
    row.followed,
    row.tooRecent,
    row.reopened ?? 'missing',
    row.anotherPull ?? 'missing',
    row.bugReports ?? 'missing',
  ]),
);
const early = snapshot.merges.filter(
  (m) =>
    ms(m.mergedAt) + Math.max(...followUps) * HOUR > ms(snapshot.asOf) &&
    m.reopenedAt.length + m.followUpMergedAt.length + m.bugCandidatesAt.length > 0,
);
if (early.length > 0)
  print(
    `Already back, though not followed for the longest window yet: ${early
      .map(
        (m) =>
          `#${m.pr} (reopened ${m.reopenedAt.length}, another PR ${m.followUpMergedAt.length}, bug reports ${m.bugCandidatesAt.length})`,
      )
      .join(', ')}.`,
    '',
  );
print(
  'Fewer defects found is not an improvement by itself: it can also mean that less was checked. Read it beside the',
  'defects that came back after the merge, over the same window.',
  '',
  '## Outliers',
  '',
);

const outliers = (figure: Complete, label: string) => {
  const sorted = measured.map((row) => row[figure]).sort((a, b) => a - b);
  const [low, high] = [quantile(sorted, 0.25), quantile(sorted, 0.75)];
  for (const row of measured.filter((row) => row[figure] > high + 1.5 * (high - low)))
    print(
      `- #${row.pr}, ${label} ${show(row[figure])} min: ${row.runs} runs, ${row.testerRuns} by Tester, ` +
        `${show(row.agentSum)} min of agent time, ${show(row.noAgent)} min with no agent, longest gap ${show(row.longestGap)} min`,
    );
};
outliers('openToMerge', 'open to merge');
outliers('agentSum', 'agent time');

const stops = sharedStops(measured);
for (const { prs, from, to } of stops)
  print(
    `- ${prs.map((pr) => `#${pr}`).join(', ')} all had no agent running from ${iso(from)} to ` +
      `${iso(to)} (${show(minutes(to - from))} min).`,
  );

print('', '## Missing data', '');
const partial = measured.filter(({ slot }) => slot === null);
print(
  `- Emulator slots: ${partial.length} of ${measured.length} merges are incomplete, because the runner's log does not cover them, ` +
    `an Android command left no lease, or a run's commands could not be read. They count as missing above. What was recorded for them is ${show(sum(partial, 'slotRecorded'))} min, a lower bound.`,
  `- Runs that ran an Android command with no recorded lease: ${sum(measured, 'androidRunsWithoutLease')}.`,
  `- Leases in the period that belong to none of these merges: ${snapshot.otherLeases.count}, ${show(minutes(snapshot.otherLeases.heldMs))} min.`,
  `- Runner log kept: ${snapshot.runnerCoverage.map(({ from, to }) => `${from} to ${to}`).join(', ') || 'none'}.`,
  `- Runs that never started: ${sum(measured, 'neverStarted')}. Runs without an end: ${sum(measured, 'unfinishedRuns') - sum(measured, 'neverStarted')}.`,
  `- Runs whose tool calls could not be read: ${sum(measured, 'runsWithoutTools')}. Tool calls without an end: ${sum(measured, 'toolCallsWithoutEnd')}.`,
  `- Started runs without usage: ${sum(measured, 'startedWithoutUsage')}.`,
);

print('', '## Each merge, in minutes');
table(
  [
    'PR',
    'Cohort',
    'Scope',
    'Device',
    'Runs',
    'Open to merge',
    'Agent summed',
    'Agent once',
    'No agent',
    'Queue alone',
    'Slots held',
  ],
  measured.map((row) => [
    `#${row.pr}`,
    row.cohort,
    row.scope,
    row.device,
    row.runs,
    show(row.openToMerge),
    show(row.agentSum),
    show(row.agentWall),
    show(row.noAgent),
    show(row.queueAlone),
    row.slot === null
      ? row.slotRecorded > 0
        ? `missing, at least ${show(row.slotRecorded)}`
        : 'missing'
      : show(row.slot),
  ]),
);

console.log(
  lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd(),
);
if (flags.json)
  writeFileSync(
    flags.json,
    `${JSON.stringify({ since: snapshot.since, until: snapshot.until, asOf: snapshot.asOf, rollouts, excluded: snapshot.excluded, merges: measured, repeats, checks, checksMissing: unrecorded.map(({ pr }) => pr), afterMerge, sharedStops: stops.map(({ prs, from, to }) => ({ prs, from: iso(from), to: iso(to) })) }, null, 1)}\n`,
  );
