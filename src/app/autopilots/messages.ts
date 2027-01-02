import type { Failure } from '../../client/failure';
import type { KeptAutopilot } from '../../services/autopilots';
import { type FailureMessage, failureMessage } from '../request-state/messages';
import { dayAndTime, timeOrDayAndTime } from '../when';
import {
  type Group,
  isActive,
  isNew,
  type LastRun,
  lastRunOf,
  markOf,
  type Narrowing,
  type Next,
  type NextAlone,
  nextAloneOf,
  nextOf,
  type Reading,
} from './standing';

// Every text of the autopilots, in one place so a later change can revise the wording at once.

export const autopilotsTitle = 'Autopilots';

export const loadingAutopilotsText = 'Loading autopilots';
/** No list, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText =
  'Autopilots have not been loaded yet. They load once you are signed in.';

export const noAutopilots = {
  title: 'No autopilots yet',
  body: 'An autopilot starts an agent on a schedule. They are set up in the browser and show here once one exists.',
} as const;

/** The failures in which nothing answered for the server, or only that it could not. */
const unanswered: ReadonlyArray<Failure['kind']> = [
  'unreachable',
  'took-too-long',
  'server-problem',
];

/** A first load that failed, with the shared reason where the server did answer. */
export const didNotLoad = (failure: Failure): FailureMessage => {
  const { what, next } = failureMessage(failure);
  return {
    what: 'Autopilots did not load',
    next: unanswered.includes(failure.kind)
      ? 'The server did not answer and nothing is saved on this phone yet. Nothing was changed.'
      : `${what} ${next}`,
  };
};

/** A guest, whom the server tells nothing of a workspace's autopilots. */
export const notAvailable = {
  title: 'Autopilots are not available',
  body: 'They are not available to this account in this workspace.',
  tile: 'Not available to this account',
} as const;

export const groupTitle: { readonly [G in Group]: string } = {
  'needs-you': 'Needs you',
  'next-up': 'Next up',
  'on-request': 'On request',
  paused: 'Paused',
};

export const narrowingLabel = (narrowing: Narrowing, count: number) =>
  `${{ all: 'All', active: 'Active', paused: 'Paused' }[narrowing]} ${count}`;

/** The day the allowance starts again, or its time when that is today or tomorrow. */
export const resetText = (at: number, now: number) => {
  const { day } = dayAndTime(at, now);
  return day === 'today' || day === 'tomorrow' ? timeOrDayAndTime(at, now) : day;
};

export const allowanceUsedUp = {
  title: 'Run allowance used up',
  body: (until: number, now: number) =>
    `Scheduled runs wait until ${resetText(until, now)}. Nothing here is broken.`,
} as const;

const stopReasons: ReadonlyMap<string | undefined, string> = new Map([
  ['agent_runtime_required', 'its agent has no runtime'],
  ['project_archived', 'its project is archived'],
  ['member_removed', 'the member it runs for was removed'],
]);

const stoppedText = ({ stopReason }: KeptAutopilot) => {
  const reason = stopReasons.get(stopReason);
  return reason === undefined ? 'Stopped by the server' : `Stopped by the server: ${reason}`;
};

/** A time in a row: "09:10" when it is today, else "tomorrow 09:10" or "14 Dec 09:10". */
const rowTime = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return day === 'today' ? time : `${day} ${time}`;
};

/** A time a row starts with, which always names its day: "Today 18:00", "Tomorrow 09:00". */
const leadingTime = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${time}`;
};

/** How the last run went and when; the time is left out when the server gave none. */
const lastRunText = (run: LastRun, at: string | undefined) => {
  const after = at === undefined ? '' : ` ${at}`;
  switch (run) {
    case 'failed':
      return `Failed${after}`;
    case 'running':
      return at === undefined ? 'Running' : `Running since ${at}`;
    case 'made-issue':
      return `Made an issue${after}`;
    case 'finished':
      return `Ran${after}`;
    case 'skipped':
      return `Skipped${after}`;
    case 'never':
      return 'Not run yet';
    case 'untold':
      return `Last ran${after}`;
    case 'unknown':
      return `Last run${after}, state not known to this app`;
  }
};

const nextText = (next: Next, now: number) => {
  switch (next?.kind) {
    case undefined:
      return undefined;
    case 'due':
      return `next ${rowTime(next.at, now)}`;
    case 'held':
      return `next after ${resetText(next.at, now)}`;
    case 'late':
      return `was due ${rowTime(next.at, now)}`;
    case 'passed':
      return `next was ${rowTime(next.at, now)}`;
    case 'webhook':
      return 'runs on a webhook';
    case 'api':
      return 'runs on an API call';
    case 'nothing':
      return 'nothing starts it';
  }
};

/** What a row that tells of its next run alone says. */
const scheduledText = (next: NextAlone, now: number) => {
  switch (next.kind) {
    case 'due':
      return leadingTime(next.at, now);
    case 'held':
      return `Next after ${resetText(next.at, now)}`;
    case 'passed':
      return `Next was ${rowTime(next.at, now)}`;
  }
};

const joined = (...parts: ReadonlyArray<string | undefined>) =>
  parts.filter((part) => part !== undefined).join(' · ');

/** How an autopilot stands, in the one line its row has for it. `isNews` says that it ran since the last visit. */
export const rowText = (autopilot: KeptAutopilot, reading: Reading, isNews: boolean) => {
  const { now } = reading;
  const { lastRunAt } = autopilot;
  const alone = nextAloneOf(autopilot, reading, isNews);
  if (alone !== undefined) return scheduledText(alone, now);
  const mark = markOf(autopilot, reading);
  const next = nextOf(autopilot, reading);
  const ranAt = lastRunAt === undefined ? undefined : rowTime(lastRunAt, now);
  if (mark === 'stopped') return stoppedText(autopilot);
  if (mark === 'paused')
    return joined('Paused', ranAt === undefined ? 'not run yet' : `last ran ${ranAt}`);
  // That its next run did not come matters more than how the last one went.
  if (mark === 'late' && next?.kind === 'late') return `Late: was due ${rowTime(next.at, now)}`;
  const run = lastRunOf(autopilot);
  const ran = lastRunText(run, ranAt);
  // One that never ran and that nothing starts has said enough.
  if (run === 'never' && next?.kind === 'nothing') return ran;
  if (isActive(autopilot)) return joined(ran, nextText(next, now));
  return joined(ran, autopilot.status === 'paused' ? 'paused' : 'state not known to this app');
};

/** Who runs an autopilot, when the phone has no name for them. */
export const unnamedRunner = (kind: string | undefined) => {
  if (kind === 'agent') return 'Agent name not known';
  return kind === 'squad' ? 'Squad name not known' : 'Not known who runs it';
};

/** The words the runs since the last visit are counted under, failures first. */
const outcomeWords: ReadonlyArray<readonly [string, ReadonlyArray<LastRun>]> = [
  ['failed', ['failed']],
  ['skipped', ['skipped']],
  ['running', ['running']],
  ['ran', ['made-issue', 'finished', 'untold']],
  ['not known', ['unknown']],
];

/** What ran since the list was last shown: "Since yesterday, 18:04: 1 failed, 1 ran"; undefined when nothing did. */
export const sinceText = (
  autopilots: ReadonlyArray<KeptAutopilot>,
  since: number | undefined,
  now: number,
) => {
  const runs = autopilots.filter((autopilot) => isNew(autopilot, since)).map(lastRunOf);
  if (since === undefined || runs.length === 0) return undefined;
  const counts = outcomeWords
    .map(([word, of]) => ({ word, count: runs.filter((run) => of.includes(run)).length }))
    .filter(({ count }) => count > 0)
    .map(({ word, count }) => `${count} ${word}`);
  return `Since ${timeOrDayAndTime(since, now)}: ${counts.join(', ')}`;
};

/** The parts of the line under the list's title. */
export const summaryText = {
  none: 'None yet',
  failed: (count: number) => `${count} failed`,
  stopped: (count: number) => `${count} stopped`,
  late: (count: number) => `${count} late`,
  running: (count: number) => `${count} running`,
  scheduled: (count: number) => `${count} scheduled`,
  onRequest: (count: number) => `${count} on request`,
  paused: (count: number) => `${count} paused`,
  notShown: (count: number) => `${count} not shown`,
} as const;
