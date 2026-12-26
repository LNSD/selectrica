import type { KeptTask } from '../../services/tasks';
import { timeOrDayAndTime } from '../when';
import { createdAt, type Group, type Reason, startedAt, type Work } from './standing';

// Every text about what an agent is working on and why it needs a person, in one place.

export const groupTitle: { readonly [G in Group]: string } = {
  attention: 'Needs attention',
  working: 'Working',
  idle: 'Idle',
};

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/**
 * How long since `at`: "12 min", "3 h" or "2 d", and "now" under a minute or for a server's clock ahead of the phone's.
 */
export const sinceText = (at: number, now: number) => {
  const passed = now - at;
  if (passed < minute) return 'now';
  if (passed < hour) return `${Math.floor(passed / minute)} min`;
  if (passed < day) return `${Math.floor(passed / hour)} h`;
  return `${Math.floor(passed / day)} d`;
};
/** The same in words: "12 min ago", or "just now". */
export const agoText = (at: number, now: number) => {
  const since = sinceText(at, now);
  return since === 'now' ? 'just now' : `${since} ago`;
};

/** What asked for a task that has no issue to name, in the app's words. */
export const kindText: { readonly [kind: string]: string } = {
  chat: 'Chat',
  autopilot: 'Scheduled work',
  doc_comment: 'Comment on a document',
  quick_create: 'Creating an issue',
};

export const privateWorkText = 'Work in a private project';
export const otherWorkText = 'Other work';

/** What a task is about, with no reference: its issue's title, or its kind. */
const taskTitle = ({ issue, kind = '', restricted }: KeptTask) =>
  issue?.title ?? kindText[kind] ?? (restricted ? privateWorkText : otherWorkText);

/** A task in one line: "SEL-237 · Build the connection bar", or its kind. */
const taskLine = (task: KeptTask) =>
  task.issue === undefined ? taskTitle(task) : `${task.issue.identifier} · ${taskTitle(task)}`;

const waitingCount = (count: number) => `${count} ${count === 1 ? 'task' : 'tasks'} waiting`;

const awayText = (state: string) =>
  state === 'offline' ? 'Runtime offline' : 'Runtime not online';

const reasonText = (reason: Reason) => {
  switch (reason.why) {
    case 'no-runtime':
      return 'No runtime';
    case 'runtime-away':
      return awayText(reason.runtime.state);
    case 'failed':
      return 'Stopped by an error';
    // The word beside the name already says that it is blocked.
    case 'blocked':
      return 'Cannot go on';
  }
};

/** In place of a time that a saved copy cannot count. */
export const lastKnownText = 'last known';

/** A row's third line for an agent at work: the longest running task, how many more, and since when. */
export const workingLine = ({ running }: Work, now: number, saved: boolean) => {
  const [first, ...more] = running;
  if (first === undefined) return undefined;
  const at = startedAt(first);
  const extra = more.length === 0 ? [] : [`+${more.length}`];
  const time = saved ? [lastKnownText] : at === undefined ? [] : [sinceText(at, now)];
  return { text: taskLine(first), aside: [...extra, ...time].join(' · ') || undefined };
};

/** A row's third line for an agent that needs a person: why, and how long the oldest task has waited. */
export const reasonLine = (reason: Reason, work: Work | undefined, now: number, saved: boolean) => {
  const waiting = work?.waiting ?? [];
  const [oldest] = waiting;
  const at = oldest === undefined ? undefined : createdAt(oldest);
  const parts = [
    reasonText(reason),
    ...(waiting.length === 0 ? [] : [waitingCount(waiting.length)]),
  ];
  return {
    text: parts.join(' · '),
    aside: saved ? lastKnownText : at === undefined ? undefined : sinceText(at, now),
  };
};

const lastUpdated = 'when last updated';

const noticeTitle = (reason: Reason, now: number, saved: boolean) => {
  const named = (what: string) => (saved ? `${what} ${lastUpdated}` : what);
  switch (reason.why) {
    case 'no-runtime':
      return named('No runtime');
    case 'runtime-away': {
      const { state, seen } = reason.runtime;
      return state === 'offline' && !saved && seen?.at !== undefined
        ? `${awayText(state)} since ${timeOrDayAndTime(seen.at, now)}`
        : named(awayText(state));
    }
    case 'failed':
      return named('Stopped by an error');
    case 'blocked':
      return named('Blocked');
  }
};

/** What ends each reason, for the tasks that wait or, with none, for the agent. */
const wayOut = (reason: Reason, waiting: number) => {
  const [they, start] = waiting === 1 ? ['It', 'starts'] : ['They', 'start'];
  switch (reason.why) {
    case 'no-runtime':
      return waiting === 0
        ? 'It can work again once it is given a runtime in Multica.'
        : `${they} ${start} once the agent is given a runtime in Multica.`;
    case 'runtime-away':
      return `${they} ${start} when ${reason.runtime.seen?.computer || 'its computer'} is back online.`;
    case 'failed':
    case 'blocked':
      return 'This ends when the agent starts its next task.';
  }
};

const areWaiting = { one: '1 task is waiting. ', many: 'tasks are waiting. ' } as const;
const wereWaiting = { one: '1 task was waiting. ', many: 'tasks were waiting. ' } as const;

/** Why an agent needs a person and what ends it, for the notice on its page. */
export const noticeText = (reason: Reason, work: Work | undefined, now: number, saved: boolean) => {
  const count = work?.waiting.length ?? 0;
  const { one, many } = saved ? wereWaiting : areWaiting;
  const waiting = count === 0 ? '' : count === 1 ? one : `${count} ${many}`;
  return { title: noticeTitle(reason, now, saved), body: `${waiting}${wayOut(reason, count)}` };
};

export const nowText = {
  title: 'Now',
  nothing: 'Nothing running or waiting.',
  nothingSaved: `Nothing was running or waiting ${lastUpdated}.`,
  /** The reply held a task the app could not read, which may be this agent's. */
  unreadable: 'Some work in this workspace could not be shown. It may be this agent’s.',
  loading: 'Loading what it is doing now…',
  notLoaded: 'Couldn’t load what it is doing now.',
  /** While the connection bar tells why, and tries again. */
  notOnPhone: 'Not saved on this phone. It shows here when you are back online.',
  notYet: 'Not loaded yet. It loads once you are signed in.',
} as const;

/** What the heading of Now counts: the running tasks, or the waiting ones when none runs. */
export const nowCount = ({ running, waiting }: Work) => {
  if (running.length > 0) return `${running.length} running`;
  return waiting.length > 0 ? `${waiting.length} waiting` : undefined;
};

/** When a saved Now was loaded, in its heading: "saved 09:29". */
export const savedText = (at: number, now: number) => `saved ${timeOrDayAndTime(at, now)}`;

export const moreWaitingText = (count: number) => `+${count} more waiting`;

const workWord = { running: 'Running', waiting: 'Waiting', unknown: 'Unknown state' } as const;

/** One task as Now shows it. From a saved copy it says how it stood, never that it goes on. */
export const taskText = (
  task: KeptTask,
  kind: 'running' | 'waiting' | 'unknown',
  now: number,
  saved: boolean,
) => {
  const word = kind === 'running' && task.state === 'dispatched' ? 'Starting' : workWord[kind];
  const [started, created] = [startedAt(task), createdAt(task)];
  const time = () => {
    if (kind === 'running')
      return started === undefined ? word : `Started ${agoText(started, now)}`;
    if (created === undefined) return word;
    const since = sinceText(created, now);
    // A state the app does not know may not be a wait, so only the task's age is told.
    return kind === 'unknown' || since === 'now'
      ? `Created ${agoText(created, now)}`
      : `${word} ${since}`;
  };
  const named = task.issue === undefined ? [] : [task.issue.identifier];
  return {
    id: task.id,
    short: [...named, ...(saved && named.length > 0 ? [] : [word])].join(' · '),
    title: taskTitle(task),
    detail: saved ? `${word} ${lastUpdated}` : time(),
  };
};

/**
 * The runtime in About: its tool, its computer and its state. A computer whose own name is not known goes by the name of
 * its first tool, which is said once when that is this one.
 */
export const runtimeText = (tool: string, computer: string, state: string, saved: boolean) => {
  const word = state === 'online' ? 'Online' : state === 'offline' ? 'Offline' : 'Unknown';
  const place = tool === computer ? tool : `${tool} · ${computer}`;
  return `${place} · ${word}${saved ? ` ${lastUpdated}` : ''}`;
};
