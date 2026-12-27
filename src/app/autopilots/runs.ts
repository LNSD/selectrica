import type { AutopilotMark } from '../../design/autopilot-row';
import type { KeptRun, ReadRuns } from '../../services/autopilot-page';
import type { KeptAutopilot } from '../../services/autopilots';
import { type LastRun, lastRunOf, type Outcome, outcomeOf } from './standing';

// What the runs of an autopilot say on its page, worked out from what the server sent. No words are chosen here.

/** How a run went. One that made an issue and is over is told by the issue, as the issue is what came of it. */
export const outcomeOfRun = ({ status, issue }: KeptRun): Outcome => {
  const outcome = outcomeOf(status);
  return outcome === 'finished' && issue !== undefined ? 'made-issue' : outcome;
};

const marks: { readonly [R in LastRun]: AutopilotMark } = {
  failed: 'failed',
  running: 'running',
  'made-issue': 'ran',
  finished: 'ran',
  skipped: 'skipped',
  never: 'waiting',
  untold: 'ran',
  unknown: 'unknown',
};
export const markOfRun = (outcome: LastRun) => marks[outcome];

/** One row of the runs: a run, or several skipped one after another, the last first. */
export type RunItem =
  | { readonly kind: 'run'; readonly run: KeptRun }
  | {
      readonly kind: 'skipped';
      readonly runs: ReadonlyArray<KeptRun>;
      /** Whether older ones that were not read may have been skipped too. */
      readonly mayGoOn: boolean;
    };

export const inRows = ({ runs, isAll }: Pick<ReadRuns, 'runs' | 'isAll'>) => {
  const rows: Array<RunItem> = [];
  let skipped: Array<KeptRun> = [];
  const close = (mayGoOn: boolean) => {
    const [only] = skipped;
    if (only !== undefined)
      rows.push(
        skipped.length === 1
          ? { kind: 'run', run: only }
          : { kind: 'skipped', runs: skipped, mayGoOn },
      );
    skipped = [];
  };
  for (const run of runs) {
    if (outcomeOf(run.status) === 'skipped') {
      skipped.push(run);
      continue;
    }
    close(false);
    rows.push({ kind: 'run', run });
  }
  close(!isAll);
  return rows;
};

/** The runs without `run`, which is told of elsewhere. */
export const withoutRun = (
  { runs, isAll }: Pick<ReadRuns, 'runs' | 'isAll'>,
  run: KeptRun | undefined,
) => ({ runs: runs.filter(({ id }) => id !== run?.id), isAll });

/** How many rows the page itself shows. */
export const recentRows = 4;

/** What the page tells of the last run, with the run itself once it is known. */
export interface Last {
  readonly outcome: LastRun;
  readonly at: number | undefined;
  readonly run?: KeptRun;
}

/** How far the server's two times of one start lie apart at the most: it writes one just after the other. */
const sameStart = 60_000;

/**
 * The last run: as the list says it, or as its own entry does once the runs have loaded. The two load apart, so a run
 * stands in for the list's only when it is the one the list means, or was read after the list.
 */
export const lastOf = (
  autopilot: KeptAutopilot,
  listLoadedAt: number,
  read: ReadRuns | undefined,
): Last => {
  const listed: Last = { outcome: lastRunOf(autopilot), at: autopilot.lastRunAt };
  const run = read?.runs[0];
  if (read === undefined || run === undefined) return listed;
  const isSame =
    run.status === autopilot.lastRun &&
    // A run that failed before it started leaves the list's time at the one before it.
    (run.at === undefined || run.at >= (autopilot.lastRunAt ?? 0) - sameStart);
  return isSame || read.loadedAt > listLoadedAt
    ? { outcome: outcomeOfRun(run), at: run.at ?? listed.at, run }
    : listed;
};
