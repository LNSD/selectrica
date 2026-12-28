#!/usr/bin/env node
// Reads merged pull requests, Multica runs and the Android runner's log, and writes one normalized snapshot for
// report.ts. It changes nothing on Multica or GitHub.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { Option, Result, Schema } from 'effect';
import {
  Agents,
  type Comment,
  Comments,
  FileNames,
  FilePages,
  IssuePage,
  IssueText,
  IssueUsage,
  isLeaseMessage,
  LeaseEvent,
  LinkedPulls,
  LogLine,
  MergedPulls,
  RunCalls,
  RunMessages,
  RunnerArchive,
  type RunReply,
  Runs,
  StatusChanges,
  Tree,
  TreeEntries,
} from './replies.ts';
import {
  type CheckRow,
  isProduction,
  type Lease,
  lengthOf,
  type Merge,
  ms,
  type Observation,
  REASONS,
  type Run,
  type Snapshot,
  union,
} from './snapshot.ts';

const REPOSITORY = 'LNSD/selectrica';
const RUNNER_LOG = join(homedir(), '.local/state/selectrica/android-runner');
// Outside the worktree, because the runner deletes its older events and a worktree does not last.
const ARCHIVE = join(homedir(), '.local/state/selectrica/delivery-report');
const AT_ONCE = 8;

const { values: flags } = parseArgs({
  options: {
    since: { type: 'string' },
    until: { type: 'string' },
    'as-of': { type: 'string' },
    out: { type: 'string', default: 'reports/delivery/snapshot.json' },
  },
});

const fail = (message: string): never => {
  console.error(`delivery-collect: ${message}`);
  process.exit(1);
};
const timeFlag = (name: string, value: string | undefined) => {
  if (value === undefined || Number.isNaN(Date.parse(value)))
    return fail(`--${name} needs a time, such as 2026-12-23T18:00:00Z`);
  return new Date(value).toISOString();
};
const since = timeFlag('since', flags.since);
const asOf = timeFlag('as-of', flags['as-of'] ?? new Date().toISOString());
const until = timeFlag('until', flags.until ?? asOf);
if (until > asOf || since >= until) fail('the times must be in the order since, until, as-of');
const known = (time: string | null | undefined): time is string =>
  typeof time === 'string' && ms(time) <= ms(asOf);

const execute = promisify(execFile);
const multicaPath = process.env.MULTICA_CLI_PATH ?? 'multica';
const ghPath = process.env.MULTICA_GH_PATH ?? 'gh';

/** Reads JSON that another program wrote. What it cannot use stops the collection, and `source` says where it is from. */
const decode = <A>(schema: Schema.Decoder<A>, source: string, text: string): A => {
  const decoded = Schema.decodeUnknownResult(Schema.fromJsonString(schema), { errors: 'all' })(
    text,
  );
  if (Result.isFailure(decoded))
    throw new Error(`${source} is not what was expected: ${decoded.failure.message}`);
  return decoded.success;
};
const read = async <A>(schema: Schema.Decoder<A>, command: string, args: string[]): Promise<A> => {
  const { stdout } = await execute(command, args, { maxBuffer: 512 * 1024 * 1024 });
  return decode(schema, `the reply to \`${args.slice(0, 4).join(' ')}\``, stdout);
};
const multica = <A>(schema: Schema.Decoder<A>, ...args: string[]) =>
  read(schema, multicaPath, [...args, '--output', 'json']);

/** Runs the work a few at a time and keeps the order of the results. */
const each = async <A, B>(items: readonly A[], work: (item: A) => Promise<B>): Promise<B[]> => {
  const results: B[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index] as A);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
};

const writePrivately = (file: string, value: unknown) => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.tmp`, JSON.stringify(value), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
};

/** Keeps a fact that cannot change any more. Whatever a rule in this file decides belongs in the key or outside. */
const cached = async <A>(
  schema: Schema.Decoder<A>,
  kind: string,
  key: string,
  load: () => Promise<A>,
): Promise<A> => {
  const file = join(ARCHIVE, kind, `${key}.json`);
  if (existsSync(file)) return decode(schema, file, readFileSync(file, 'utf8'));
  const value = await load();
  writePrivately(file, value);
  return value;
};
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

// --- The Android runner's log -------------------------------------------------------------------------------

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(LogLine));

/** Adds what the runner still has to the archive, and returns everything archived. */
const runnerEvents = (): RunnerArchive => {
  const file = join(ARCHIVE, 'runner.json');
  const archive: RunnerArchive = existsSync(file)
    ? decode(RunnerArchive, file, readFileSync(file, 'utf8'))
    : { events: [], coverage: [] };
  const lines = existsSync(RUNNER_LOG)
    ? readdirSync(RUNNER_LOG)
        .filter((name) => /^events\.jsonl(\.\d)?$/.test(name))
        .flatMap((name) => readFileSync(join(RUNNER_LOG, name), 'utf8').split('\n'))
    : [];
  const byKey = new Map(
    archive.events.map((event) => [`${event.leaseId} ${event.message}`, event]),
  );
  let from: string | undefined;
  for (const line of lines) {
    // None for a line cut short by a crash, and for the empty one at the end.
    const entry = Option.getOrUndefined(decodeLine(line));
    if (entry === undefined) continue;
    if (from === undefined || entry.at < from) from = entry.at;
    if (!isLeaseMessage(entry.message)) continue;
    const event = decode(LeaseEvent, 'a lease in the runner log', line);
    byKey.set(`${event.leaseId} ${event.message}`, event);
  }
  const events = [...byKey.values()].sort((a, b) => a.at.localeCompare(b.at));
  const spans = archive.coverage.map(({ from, to }) => [ms(from), ms(to)] as const);
  // The log is complete up to now, even when its last event is older.
  if (from !== undefined) spans.push([ms(from), Date.now()]);
  const coverage = union(spans).map(([a, b]) => ({
    from: new Date(a).toISOString(),
    to: new Date(b).toISOString(),
  }));
  writePrivately(file, { events, coverage });
  return { events, coverage };
};

type HeldLease = Lease & { worktree: string };

/** The leases that had ended by `--as-of`. */
const leasesFrom = (events: readonly LeaseEvent[]): HeldLease[] => {
  const waits = new Map(
    events.flatMap((e) => (e.message === 'lease granted' ? [[e.leaseId, e.waitedMs]] : [])),
  );
  return events.flatMap((e) =>
    e.message === 'lease released' && known(e.at)
      ? [
          {
            grantedAt: new Date(ms(e.at) - e.heldMs).toISOString(),
            releasedAt: e.at,
            heldMs: e.heldMs,
            waitedMs: waits.get(e.leaseId) ?? null,
            worktree: e.worktree,
          },
        ]
      : [],
  );
};

// --- Runs ---------------------------------------------------------------------------------------------------

// Only where a shell would run it. A command that writes a comment often quotes a recipe, as code or in a table row.
// Add the new name when a recipe is renamed, and keep the old one: older runs used it.
const ANDROID =
  /(?:^|[;&|(]|\s-c|\b(?:do|then|time|timeout \S+))\s*(?:\w+=\S*\s+)*just\s+(?:android-(?:start|self-hosted|loop|test|profile|trace)|test-device)\b/m;
const QUOTED = /^\s*\|.*$|`[^`\n]*`/gm;
const usesAndroid = (command: string) => ANDROID.test(command.replace(QUOTED, ''));
const RULE = hashOf(`${ANDROID.source} ${QUOTED.source}`).slice(0, 12);

const commandOf = (input: unknown) =>
  typeof input === 'object' && input !== null && 'command' in input ? String(input.command) : '';

// The commands themselves are not kept, because they can hold anything. So the key names the rule that read them.
const callsOf = (runId: string): Promise<RunCalls> =>
  cached(RunCalls, 'calls', `${runId}-${RULE}`, async () => {
    const messages = await multica(RunMessages, 'issue', 'run-messages', runId);
    const ends = new Map(
      messages.flatMap((m) => (m.type === 'tool_result' ? [[m.call_id, ms(m.created_at)]] : [])),
    );
    const uses = messages.filter((message) => message.type === 'tool_use');
    return {
      calls: uses.map((use) => [ms(use.created_at), ends.get(use.call_id) ?? null] as const),
      usedAndroid: uses.some((use) => usesAndroid(commandOf(use.input))),
    };
  });

type IssueRun = { run: Omit<Run, 'leased'>; workDir: string | null };

const readRun = async (raw: RunReply, roles: Map<string, string>): Promise<IssueRun> => {
  const completedAt = known(raw.completed_at) ? raw.completed_at : null;
  // Only a finished run's messages are final. The report counts the runs whose messages are missing.
  const read = completedAt
    ? await callsOf(raw.id).catch((error: unknown) => {
        console.error(`delivery-collect: no tool calls for run ${raw.id}: ${String(error)}`);
        return null;
      })
    : null;
  const ended = (read?.calls ?? []).flatMap(([from, to]) =>
    to === null ? [] : [[from, to] as const],
  );
  return {
    workDir: raw.work_dir ?? null,
    run: {
      id: raw.id,
      role: roles.get(raw.agent_id) ?? 'unknown',
      status: raw.status,
      createdAt: raw.created_at,
      startedAt: known(raw.started_at) ? raw.started_at : null,
      completedAt,
      usage: raw.usage?.length
        ? raw.usage.map((entry) => ({
            model: entry.model,
            input: entry.input_tokens,
            output: entry.output_tokens,
            cacheRead: entry.cache_read_tokens,
            cacheWrite: entry.cache_write_tokens,
          }))
        : null,
      tools: read && {
        calls: read.calls.length,
        unfinished: read.calls.length - ended.length,
        sumMs: lengthOf(ended),
        unionMs: lengthOf(union(ended)),
      },
      usedAndroid: read?.usedAndroid ?? false,
    },
  };
};

// --- Results on the issue -----------------------------------------------------------------------------------

const GATES: Record<string, { criterion: string; line: RegExp }> = {
  Tester: {
    criterion: 'functional acceptance',
    line: /^QA: (PASS|FAIL|BLOCKED) ([0-9a-f]{40}) ([0-9a-f]{40})/m,
  },
  'Coverage Reviewer': {
    criterion: 'regression coverage',
    line: /^QA: (ADEQUATE|GAPS|BLOCKED) ([0-9a-f]{40}) ([0-9a-f]{40})/m,
  },
  Critic: {
    criterion: 'quality review',
    line: /^QUALITY VERDICT: (APPROVE|CHANGES)\s+Head: ([0-9a-f]{40})\s+Base: ([0-9a-f]{40})/m,
  },
  Verifier: {
    criterion: 'correctness review',
    line: /^VERDICT: (APPROVE|CHANGES)\s+Head: ([0-9a-f]{40})\s+Base: ([0-9a-f]{40})/m,
  },
};

// The format is in ../../code-test/references/evidence.md, under "In a verdict".
const CHECKS_HEADER = /^\|\s*Check\s*\|.*\bExecution\b/;
const NO_CHECKS = /^Checks: none\.?\s*$/m;
const FENCED = /^\s*```[\s\S]*?^\s*```/gm;
const cellsOf = (line: string) =>
  line
    .trim()
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((cell) => cell.trim());

const checkRow = (line: string): CheckRow => {
  const [check = '', level = '', execution, result = '', why = '', ...rest] = cellsOf(line);
  const reason = REASONS.find((one) => one === /^\w+/.exec(why)?.[0]);
  const complete =
    check !== '' &&
    /^(?:L[0-4]|gate)\b/.test(level) &&
    /^(?:passed|failed|blocked)$/.test(result) &&
    why !== '' &&
    rest.length === 0;
  if (complete && execution === 'ran' && reason)
    return { check, said: { execution, level, result, reason } };
  // Evidence is carried forward only from a pass at a revision that the row names.
  if (complete && execution === 'carried' && result === 'passed' && /\b[0-9a-f]{40}\b/.test(why))
    return { check, said: { execution, level, result } };
  return { check, said: null };
};

/** The checks a verdict lists, none when it says that it has none, and null when it does not say. */
const checksOf = (content: string): CheckRow[] | null => {
  const lines = content.replace(FENCED, '').split('\n');
  const header = lines.findIndex((line) => CHECKS_HEADER.test(line));
  if (header < 0) return NO_CHECKS.test(lines.join('\n')) ? [] : null;
  const after = lines.slice(header + 2);
  const end = after.findIndex((line) => !line.startsWith('|'));
  const rows = (end < 0 ? after : after.slice(0, end)).map(checkRow);
  return rows.length > 0 ? rows : [{ check: '', said: null }];
};

const PLAN_HEADER = /^\|\s*Criterion\s*\|\s*Level\s*\|\s*Owner\s*\|/;

const observationsOf = (comment: Comment, role: string): Observation[] => {
  const runId = comment.source_task_id ?? null;
  const at = comment.created_at;
  const found: Observation[] = [];
  const gate = GATES[role];
  const match = gate?.line.exec(comment.content);
  if (gate && match) {
    const [, result = '', head = '', base = ''] = match;
    found.push({
      source: 'verdict',
      criterion: gate.criterion,
      role,
      head,
      base,
      result,
      at,
      runId,
      checks: checksOf(comment.content),
    });
  }
  let inPlan = false;
  for (const line of comment.content.split('\n')) {
    if (PLAN_HEADER.test(line)) inPlan = true;
    else if (!line.startsWith('|')) inPlan = false;
    else if (inPlan) {
      const [criterion = '', , owner = '', , , revision = '', result = ''] = cellsOf(line);
      const [head, base = null] = revision.match(/\b[0-9a-f]{7,40}\b/g) ?? [];
      if (head && /^(passed|failed|blocked)$/.test(result))
        found.push({
          source: 'plan',
          criterion,
          role: owner,
          head,
          base,
          result,
          at,
          runId,
          checks: null,
        });
    }
  }
  return found;
};

const DEVICE_ROW =
  /^\|(?!.*\b(?:no device|not needed|not required)\b).*\b(?:L3|L4|emulator|device)\b/im;

// --- Merges -------------------------------------------------------------------------------------------------

type Issue = {
  key: string;
  /** What a bug report says. Null for an issue that is not a bug. */
  bugText: string | null;
  createdAt: string;
  pulls: { number: number; mergedAt: string }[];
};

const readIssues = async (): Promise<Issue[]> => {
  const issues: (typeof IssuePage.Type)['issues'][number][] = [];
  for (;;) {
    const page = await multica(
      IssuePage,
      ...['issue', 'list', '--include-closed', '--limit', '100', '--offset', String(issues.length)],
      ...['--sort', 'created_at', '--direction', 'desc'],
      ...['--fields', 'identifier,labels,created_at,last_activity_at'],
    );
    issues.push(...page.issues);
    if (!page.has_more || page.issues.length === 0) break;
  }
  // An issue's own merge counts as activity, so one that has been quiet since before the period has none in it.
  const active = issues.filter(
    (issue) => !issue.last_activity_at || ms(issue.last_activity_at) >= ms(since),
  );
  return each(active, async (issue) => {
    const key = issue.identifier;
    const linked = await multica(LinkedPulls, 'issue', 'pull-requests', key);
    const isBug = (issue.labels ?? []).some((label) => label.name === 'bug');
    const text = isBug
      ? await multica(IssueText, 'issue', 'get', key, '--fields', 'description')
      : undefined;
    return {
      key,
      bugText: text ? (text.description ?? '') : null,
      createdAt: issue.created_at,
      pulls: (linked.pull_requests ?? [])
        .flatMap(({ number, repo_owner, repo_name, merged_at }) =>
          `${repo_owner}/${repo_name}` === REPOSITORY && known(merged_at)
            ? [{ number, mergedAt: merged_at }]
            : [],
        )
        .sort((a, b) => a.mergedAt.localeCompare(b.mergedAt)),
    };
  });
};

/** The pull request of an issue that something at this time belongs to: the next to merge, or the last one. */
const ownerAt = (issue: Issue, at: string) =>
  (issue.pulls.find((pull) => ms(pull.mergedAt) >= ms(at)) ?? issue.pulls.at(-1))?.number;

type IssueRecord = {
  issue: Issue;
  runs: IssueRun[];
  comments: Comment[];
  reopenedAt: string[];
  price: Merge['price'];
};

const readIssueRecord = async (issue: Issue, roles: Map<string, string>): Promise<IssueRecord> => {
  const [runs, comments, changes, usage] = await Promise.all([
    multica(Runs, 'issue', 'runs', issue.key),
    multica(Comments, 'issue', 'comment', 'list', issue.key, '--full'),
    multica(StatusChanges, 'issue', 'timeline', issue.key, '--action', 'status_changed'),
    multica(IssueUsage, 'issue', 'usage', issue.key),
  ]);
  return {
    issue,
    runs: await each(
      runs.filter((run) => known(run.created_at)),
      (run) => readRun(run, roles),
    ),
    comments: comments.filter((comment) => known(comment.created_at)),
    reopenedAt: changes
      .filter((change) => known(change.created_at) && change.details.from === 'done')
      .map((change) => change.created_at),
    price: {
      ticks: usage.cost_usd_ticks,
      unpricedTokens:
        usage.uncosted_input_tokens +
        usage.uncosted_output_tokens +
        usage.uncosted_cache_read_tokens +
        usage.uncosted_cache_write_tokens,
      runsWithoutUsage: usage.unreported_task_count,
    },
  };
};

const filesOf = (pr: number) =>
  cached(FileNames, 'files', String(pr), async () => {
    const pages = await read(FilePages, ghPath, [
      ...['api', '--paginate', '--slurp', `repos/${REPOSITORY}/pulls/${pr}/files?per_page=100`],
    ]);
    return pages.flat().map((file) => file.filename);
  });

// GitHub's answer to a tree request for a revision that it does not have. It sends 422 for other reasons too.
const NO_SUCH_REVISION = /SHA must identify a commit or a tree\. \(HTTP 422\)|\(HTTP 404\)/;

/** Null only when GitHub says that it does not have the revision. Any other failure stops the collection. */
const productionOf = async (revision: string): Promise<string | null> => {
  try {
    const entries = await cached(TreeEntries, 'trees', revision, async () => {
      const path = `repos/${REPOSITORY}/git/trees/${revision}?recursive=1`;
      const { truncated, tree } = await read(Tree, ghPath, ['api', path]);
      if (truncated) throw new Error(`the tree of ${revision} is too large to compare`);
      return tree.filter((entry) => entry.type === 'blob');
    });
    const files = entries.filter(({ path }) => isProduction(path));
    return hashOf(files.map(({ path, mode, sha }) => `${path} ${mode} ${sha}`).join('\n'));
  } catch (error) {
    if (error instanceof Error && 'stderr' in error && NO_SUCH_REVISION.test(String(error.stderr)))
      return null;
    throw error;
  }
};

type Pull = (typeof MergedPulls.Type)[number];

/** A merged pull request with what belongs to it. */
type Candidate = { pull: Pull; records: IssueRecord[]; runs: IssueRun[] };

const candidateOf = (pull: Pull, all: readonly IssueRecord[]): Candidate => {
  const records = all.filter(({ issue }) =>
    issue.pulls.some(({ number }) => number === pull.number),
  );
  const runs = records.flatMap(({ issue, runs }) =>
    runs.filter(({ run }) => ownerAt(issue, run.createdAt) === pull.number),
  );
  return { pull, records, runs };
};

const whyLeftOut = ({ records, runs }: Candidate) => {
  if (records.length === 0) return 'no linked issue';
  return runs.some(({ run }) => run.role === 'Tester') ? undefined : 'no Tester run';
};

type Assigned = { byPull: Map<number, Lease[]>; leasedRuns: Set<string>; others: Lease[] };

/** Gives each lease to the merge whose issue worked in its worktree at the time, and names the runs that held it. */
const assignLeases = (leases: readonly HeldLease[], merges: readonly Candidate[]): Assigned => {
  const assigned: Assigned = { byPull: new Map(), leasedRuns: new Set(), others: [] };
  for (const { worktree, ...lease } of leases) {
    const workedThere = ({ workDir }: IssueRun) =>
      workDir !== null && worktree.startsWith(`${workDir}/`);
    const merge = merges.find(({ pull, records }) =>
      records.some(
        ({ issue, runs }) =>
          runs.some(workedThere) && ownerAt(issue, lease.grantedAt) === pull.number,
      ),
    );
    if (!merge) {
      assigned.others.push(lease);
      continue;
    }
    const { number } = merge.pull;
    assigned.byPull.set(number, [...(assigned.byPull.get(number) ?? []), lease]);
    for (const { run } of merge.runs.filter(workedThere))
      if (
        run.startedAt &&
        ms(run.startedAt) <= ms(lease.releasedAt) &&
        ms(run.completedAt ?? asOf) >= ms(lease.grantedAt)
      )
        assigned.leasedRuns.add(run.id);
  }
  return assigned;
};

const mergeOf = async (
  { pull, records, runs }: Candidate,
  { byPull, leasedRuns }: Assigned,
  issues: readonly Issue[],
  roles: Map<string, string>,
): Promise<Merge> => {
  const pr = pull.number;
  const after = (times: string[]) => times.filter((at) => ms(at) > ms(pull.mergedAt)).sort();
  const total = (figure: keyof Merge['price']) =>
    records.reduce((sum, { price }) => sum + price[figure], 0);
  const comments = records.flatMap(({ issue, comments }) =>
    comments.filter((comment) => ownerAt(issue, comment.created_at) === pr),
  );
  const names = [
    new RegExp(`#${pr}\\b`),
    ...records.map(({ issue }) => new RegExp(`\\b${issue.key}\\b`)),
  ];
  const bugs = issues.filter(
    ({ bugText, createdAt }) =>
      bugText !== null && known(createdAt) && names.some((name) => name.test(bugText)),
  );
  return {
    pr,
    openedAt: pull.createdAt,
    mergedAt: pull.mergedAt,
    issues: records.length,
    sharesIssue: records.some(({ issue }) => issue.pulls.length > 1),
    files: [...(await filesOf(pr))],
    deviceStated: comments.some((comment) => DEVICE_ROW.test(comment.content)),
    runs: runs
      .map(({ run }) => ({ ...run, leased: leasedRuns.has(run.id) }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    leases: byPull.get(pr) ?? [],
    observations: comments
      .flatMap((comment) =>
        observationsOf(comment, roles.get(comment.author_id ?? '') ?? 'unknown'),
      )
      .sort((a, b) => a.at.localeCompare(b.at)),
    price: {
      ticks: total('ticks'),
      unpricedTokens: total('unpricedTokens'),
      runsWithoutUsage: total('runsWithoutUsage'),
    },
    reopenedAt: after(records.flatMap(({ reopenedAt }) => reopenedAt)),
    followUpMergedAt: after(
      records.flatMap(({ issue }) => issue.pulls.map(({ mergedAt }) => mergedAt)),
    ),
    bugCandidatesAt: after(bugs.map(({ createdAt }) => createdAt)),
  };
};

const collect = async (): Promise<Snapshot> => {
  const { events, coverage } = runnerEvents();
  const [agents, issues, merged] = await Promise.all([
    multica(Agents, 'agent', 'list'),
    readIssues(),
    read(MergedPulls, ghPath, [
      ...['pr', 'list', '--repo', REPOSITORY, '--state', 'merged', '--limit', '1000'],
      ...['--search', `merged:${since}..${until}`, '--json', 'number,createdAt,mergedAt'],
    ]),
  ]);
  const roles = new Map(agents.map((agent) => [agent.id, agent.name]));
  const inPeriod = (at: string) => ms(at) >= ms(since) && ms(at) <= ms(until);
  const pulls = merged
    .filter((pull) => inPeriod(pull.mergedAt))
    .sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
  const wanted = new Set(pulls.map(({ number }) => number));
  const records = await each(
    issues.filter((issue) => issue.pulls.some(({ number }) => wanted.has(number))),
    (issue) => readIssueRecord(issue, roles),
  );

  const candidates = pulls.map((pull) => candidateOf(pull, records));
  const counted = candidates.filter((candidate) => whyLeftOut(candidate) === undefined);
  const assigned = assignLeases(leasesFrom(events), counted);
  const merges = await each(counted, (candidate) => mergeOf(candidate, assigned, issues, roles));
  const revisions = [...new Set(merges.flatMap((m) => m.observations.map((o) => o.head)))].sort();
  const production = await each(
    revisions,
    async (revision) => [revision, await productionOf(revision)] as const,
  );
  const others = assigned.others.filter(({ grantedAt }) => inPeriod(grantedAt));
  return {
    version: 2,
    since,
    until,
    asOf,
    runnerCoverage: coverage
      .filter(({ from }) => known(from))
      .map(({ from, to }) => ({ from, to: known(to) ? to : asOf })),
    otherLeases: {
      count: others.length,
      heldMs: others.reduce((sum, { heldMs }) => sum + heldMs, 0),
    },
    merges,
    excluded: candidates.flatMap((candidate) => {
      const reason = whyLeftOut(candidate);
      return reason ? [{ pr: candidate.pull.number, reason }] : [];
    }),
    production: Object.fromEntries(production),
  };
};

const snapshot = await collect().catch((error: unknown) =>
  fail(error instanceof Error ? error.message : String(error)),
);
mkdirSync(dirname(flags.out), { recursive: true });
writeFileSync(flags.out, `${JSON.stringify(snapshot, null, 1)}\n`);
console.log(`${snapshot.merges.length} merges, ${snapshot.excluded.length} left out: ${flags.out}`);
