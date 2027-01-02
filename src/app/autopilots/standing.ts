import type { AutopilotMark, AutopilotRowMark } from '../../design/autopilot-row';
import type { KeptAutopilot } from '../../services/autopilots';

// How each autopilot stands, worked out from what the server sent when it is drawn: the group it is in, its mark, and
// what the list, the bar and the full menu count. No words are chosen here.

/** What an autopilot is read against. */
export interface Reading {
  readonly now: number;
  /** When the list loaded. */
  readonly loadedAt: number;
  /** Whether the list may be out of date, so that nothing is said of now from it. */
  readonly stale: boolean;
  /** Until when the server holds scheduled runs back, undefined when it does not. */
  readonly heldUntil: number | undefined;
}

/**
 * The same reading with the connection lost, or with it back. Its words may be of another length, and the list keeps room
 * for both, so its rows stay where they are when one takes the place of the other.
 */
export const acrossDrop = (reading: Reading): Reading => ({ ...reading, stale: !reading.stale });

/** How long past its time a run may be before it is late: past that the server drops it rather than starting it. */
export const lateAfter = 5 * 60_000;

/** How a run went. `unknown` is a state this app has no word for. */
export type Outcome = 'failed' | 'running' | 'made-issue' | 'finished' | 'skipped' | 'unknown';

/** How the last run went, if there was one. `untold` ran on a server that does not say how. */
export type LastRun = Outcome | 'never' | 'untold';

const runStates: ReadonlyMap<string, Outcome> = new Map([
  ['failed', 'failed'],
  ['pending', 'running'],
  ['running', 'running'],
  ['issue_created', 'made-issue'],
  ['completed', 'finished'],
  ['skipped', 'skipped'],
]);

/** How a run went, by the state the server gives it. */
export const outcomeOf = (state: string): Outcome => runStates.get(state) ?? 'unknown';

export const lastRunOf = ({ lastRun, lastRunAt }: KeptAutopilot): LastRun => {
  if (lastRun === undefined) return lastRunAt === undefined ? 'never' : 'untold';
  return outcomeOf(lastRun);
};

export const isActive = ({ status }: KeptAutopilot) => status === 'active';
export const isPaused = ({ status }: KeptAutopilot) => status === 'paused';
/** Whether the server stopped it, which alone gives a reason. */
export const isStopped = (autopilot: KeptAutopilot) =>
  !isActive(autopilot) && autopilot.stopReason !== undefined;

/** A next run that a row may tell of with nothing beside it. */
export interface NextAlone {
  readonly kind: 'due' | 'held' | 'passed';
  readonly at: number;
}

/**
 * What comes next for an autopilot: a run at a time, one the allowance holds back, one that is late, one whose time
 * passed since the list loaded, a `call` from outside, or nothing that starts it. Undefined when the server does not
 * say.
 */
export type Next =
  | NextAlone
  | { readonly kind: 'late'; readonly at: number }
  | { readonly kind: 'webhook' | 'api' | 'nothing' }
  | undefined;

export const nextOf = (autopilot: KeptAutopilot, reading: Reading): Next => {
  const { nextRunAt, triggers, lastRun } = autopilot;
  const { now, loadedAt, stale, heldUntil } = reading;
  if (!isActive(autopilot)) return undefined;
  if (nextRunAt !== undefined) {
    if (heldUntil !== undefined) return { kind: 'held', at: heldUntil };
    if (nextRunAt >= now) return { kind: 'due', at: nextRunAt };
    // Only a list loaded after that time knows that the run did not come.
    if (!stale && loadedAt - nextRunAt > lateAfter) return { kind: 'late', at: nextRunAt };
    return { kind: stale || now - nextRunAt > lateAfter ? 'passed' : 'due', at: nextRunAt };
  }
  if (triggers.includes('schedule')) return undefined;
  if (triggers.includes('webhook')) return { kind: 'webhook' };
  if (triggers.includes('api')) return { kind: 'api' };
  // A server that does not say how the last run went does not say what starts the next one either.
  return triggers.length === 0 && lastRun !== undefined ? { kind: 'nothing' } : undefined;
};

export const markOf = (autopilot: KeptAutopilot, reading: Reading): AutopilotMark => {
  if (isStopped(autopilot)) return 'stopped';
  const run = lastRunOf(autopilot);
  if (run === 'failed' || run === 'running') return run;
  if (isPaused(autopilot)) return 'paused';
  if (!isActive(autopilot)) return 'unknown';
  const next = nextOf(autopilot, reading);
  if (next?.kind === 'late') return 'late';
  if (run === 'unknown' || run === 'skipped') return run;
  return run === 'never' ? 'waiting' : 'ran';
};

/**
 * The next run that its row in the list tells of alone; undefined with none, or when something about the last one has to
 * be told. One that ran since the last visit says how that went.
 */
export const nextAloneOf = (
  autopilot: KeptAutopilot,
  reading: Reading,
  isNews: boolean,
): NextAlone | undefined => {
  const mark = markOf(autopilot, reading);
  if (isNews || (mark !== 'ran' && mark !== 'waiting')) return undefined;
  const next = nextOf(autopilot, reading);
  return next?.kind === 'due' || next?.kind === 'held' || next?.kind === 'passed'
    ? next
    : undefined;
};

/** The mark of its row in the list. */
export const rowMarkOf = (
  autopilot: KeptAutopilot,
  reading: Reading,
  isNews: boolean,
): AutopilotRowMark =>
  nextAloneOf(autopilot, reading, isNews) === undefined ? markOf(autopilot, reading) : 'scheduled';

export type Group = 'needs-you' | 'next-up' | 'on-request' | 'paused';

export const groupOf = (autopilot: KeptAutopilot): Group => {
  if (isStopped(autopilot) || lastRunOf(autopilot) === 'failed') return 'needs-you';
  if (isPaused(autopilot)) return 'paused';
  return autopilot.nextRunAt !== undefined || autopilot.triggers.includes('schedule')
    ? 'next-up'
    : 'on-request';
};

const groupOrder: ReadonlyArray<Group> = ['needs-you', 'next-up', 'on-request', 'paused'];

const byLatestRun = (a: KeptAutopilot, b: KeptAutopilot) => (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0);
const bySoonestNext = (a: KeptAutopilot, b: KeptAutopilot) =>
  (a.nextRunAt ?? Number.MAX_VALUE) - (b.nextRunAt ?? Number.MAX_VALUE);

/** The groups that have any, in their fixed order: the soonest next run first, elsewhere the latest run first. */
export const inGroups = (autopilots: ReadonlyArray<KeptAutopilot>) =>
  groupOrder
    .map((group) => ({
      group,
      items: autopilots
        .filter((autopilot) => groupOf(autopilot) === group)
        .sort(group === 'next-up' ? bySoonestNext : byLatestRun),
    }))
    .filter(({ items }) => items.length > 0);

/** What the list is narrowed to. A state this app does not know is in neither `active` nor `paused`. */
export type Narrowing = 'all' | 'active' | 'paused';

export const narrowed = (
  autopilots: ReadonlyArray<KeptAutopilot>,
): Readonly<Record<Narrowing, ReadonlyArray<KeptAutopilot>>> => ({
  all: autopilots,
  active: autopilots.filter(isActive),
  paused: autopilots.filter(isPaused),
});

/** Whether its last run is newer than `since`, when the list was last shown; never on a first visit. */
export const isNew = ({ lastRunAt }: KeptAutopilot, since: number | undefined) =>
  since !== undefined && lastRunAt !== undefined && lastRunAt > since;

/**
 * Whether a run came due after the list loaded and is now past its time, so only a newer list can say what became of
 * it.
 */
export const hasUntoldRun = (
  autopilots: ReadonlyArray<KeptAutopilot>,
  { now, loadedAt, heldUntil }: Reading,
) =>
  heldUntil === undefined &&
  autopilots.some(
    (autopilot) =>
      isActive(autopilot) &&
      autopilot.nextRunAt !== undefined &&
      now - autopilot.nextRunAt > lateAfter &&
      loadedAt - autopilot.nextRunAt <= lateAfter,
  );
