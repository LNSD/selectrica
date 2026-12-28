// What delivery-collect writes and delivery-report reads. It holds no free text, title or path of a worktree.

export type Usage = {
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

/** Tool calls of a run. `unionMs` counts time once when calls overlap; `sumMs` counts every call in full. */
export type ToolTime = { calls: number; unfinished: number; sumMs: number; unionMs: number };

export type Run = {
  id: string;
  role: string;
  status: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  /** Null when the run reported none, which is not the same as zero tokens. */
  usage: Usage[] | null;
  /** Null when the run's messages could not be read. */
  tools: ToolTime | null;
  /** It ran an Android command that needs an emulator. */
  usedAndroid: boolean;
  /** The runner recorded a lease for it. */
  leased: boolean;
};

export type Lease = {
  grantedAt: string;
  releasedAt: string;
  heldMs: number;
  waitedMs: number | null;
};

/** Why a check was executed. `none` says that an earlier pass still held and nothing asked for the check again. */
export const REASONS = ['first', 'required', 'changed', 'challenge', 'none'] as const;

/** One row of the checks that a verdict lists. Null stands for a row that does not say what it must. */
export type CheckRow = {
  check: string;
  said:
    | { execution: 'ran'; level: string; result: string; reason: (typeof REASONS)[number] }
    | { execution: 'carried'; level: string; result: string }
    | null;
};

/** One recorded result: a verdict on a gate, or a passed, failed or blocked row of a verification plan. */
export type Observation = {
  source: 'verdict' | 'plan';
  criterion: string;
  role: string;
  head: string;
  base: string | null;
  result: string;
  at: string;
  runId: string | null;
  /** What a verdict says about its checks. Null when it says nothing, and for a plan row. */
  checks: CheckRow[] | null;
};

export type Price = {
  /** The part of the cost that Multica could price, in its own units. */
  ticks: number;
  unpricedTokens: number;
  runsWithoutUsage: number;
};

export type Merge = {
  pr: number;
  openedAt: string;
  mergedAt: string;
  issues: number;
  /** An issue of this merge has another merged pull request, so its price covers more than this merge. */
  sharesIssue: boolean;
  files: string[];
  /** A check table on the issue names an emulator or device check. */
  deviceStated: boolean;
  runs: Run[];
  leases: Lease[];
  observations: Observation[];
  price: Price;
  /** When an issue left its done status after the merge. */
  reopenedAt: string[];
  /** When a later pull request of the same issue merged. */
  followUpMergedAt: string[];
  /** When a bug that names this pull request or its issue was reported. Each needs a person to confirm it. */
  bugCandidatesAt: string[];
};

export type Span = { from: string; to: string };

export type Snapshot = {
  version: 2;
  since: string;
  until: string;
  asOf: string;
  /** The periods whose runner events were kept. */
  runnerCoverage: Span[];
  /** Emulator leases in the period that belong to no merge in it. */
  otherLeases: { count: number; heldMs: number };
  merges: Merge[];
  excluded: { pr: number; reason: string }[];
  /** For each revision, a hash of the production files in its tree. Null when GitHub no longer has it. */
  production: Record<string, string | null>;
};

/** What the app is built from. A test, a document or a tool can change without changing the app. */
export const isProduction = (path: string) =>
  /^(?:src|assets)\//.test(path)
    ? !/\.test\.tsx?$/.test(path)
    : /^(?:index\.ts|app\.json|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/.test(path);

export const ms = (time: string) => Date.parse(time);

/** The intervals with overlaps joined, in order. */
export const union = (intervals: readonly (readonly [number, number])[]): [number, number][] => {
  const joined: [number, number][] = [];
  for (const [from, to] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const last = joined.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else if (to > from) joined.push([from, to]);
  }
  return joined;
};

export const lengthOf = (intervals: readonly (readonly [number, number])[]) =>
  intervals.reduce((total, [from, to]) => total + to - from, 0);

/** The part of the intervals inside a window. */
export const within = (
  intervals: readonly (readonly [number, number])[],
  [from, to]: readonly [number, number],
): [number, number][] =>
  intervals
    .map(([a, b]): [number, number] => [Math.max(a, from), Math.min(b, to)])
    .filter(([a, b]) => b > a);
