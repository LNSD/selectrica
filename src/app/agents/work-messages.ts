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
    case 'blocked':
      return 'Blocked';
  }
};

/**
 * A row's third line for an agent at work: the longest running task, how many more, and since when. A saved copy tells
 * no time, which it cannot count.
 */
export const workingLine = ({ running }: Work, now: number, saved: boolean) => {
  const [first, ...more] = running;
  if (first === undefined) return undefined;
  const at = startedAt(first);
  const extra = more.length === 0 ? [] : [`+${more.length}`];
  const time = saved || at === undefined ? [] : [sinceText(at, now)];
  return { text: taskLine(first), aside: [...extra, ...time].join(' · ') || undefined };
};

/**
 * A row's third line for an agent that needs a person: why, and how long the oldest task has waited, which a saved copy
 * does not tell.
 */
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
    aside: saved || at === undefined ? undefined : sinceText(at, now),
  };
};

const noticeTitle = (reason: Reason, now: number, saved: boolean) => {
  switch (reason.why) {
    case 'no-runtime':
      return 'No runtime';
    case 'runtime-away': {
      const { state, seen } = reason.runtime;
      const away = seen?.computer
        ? `${seen.computer} ${state === 'offline' ? 'offline' : 'not online'}`
        : awayText(state);
      return state === 'offline' && !saved && seen?.at !== undefined
        ? `${away} since ${timeOrDayAndTime(seen.at, now)}`
        : away;
    }
    case 'failed':
      return 'Stopped by an error';
    case 'blocked':
      return 'Blocked';
  }
};

/** What ends each reason, for the tasks that wait or, with none, for the agent. */
const wayOut = (reason: Reason, waiting: number) => {
  const tasksStart = waiting === 1 ? 'This task starts' : 'Its tasks start';
  switch (reason.why) {
    case 'no-runtime':
      return waiting === 0
        ? 'It can work again once it is given a runtime in Multica.'
        : `${tasksStart} once the agent is given a runtime in Multica.`;
    case 'runtime-away':
      // The title names the computer when it is known.
      return `${tasksStart} when ${reason.runtime.seen?.computer ? 'it' : 'its computer'} is back online.`;
    case 'failed':
    case 'blocked':
      return 'This ends when the agent starts its next task.';
  }
};

/** Why an agent needs a person and what ends it, for the notice on its page. Now lists the tasks that wait. */
export const noticeText = (
  reason: Reason,
  work: Work | undefined,
  now: number,
  saved: boolean,
) => ({
  title: noticeTitle(reason, now, saved),
  body: wayOut(reason, work?.waiting.length ?? 0),
});

export const nowText = {
  title: 'Now',
  nothing: 'Nothing running or waiting.',
  /** In place of all that is said of its work, for an agent that no run is known of. */
  neverRan: 'Nothing running or waiting, and no runs yet.',
  /** The reply held a task the app could not read, which may be this agent's. */
  unreadable: 'Some work in this workspace could not be shown. It may be this agent’s.',
  loading: 'Loading what it is doing now…',
  notLoaded: 'Couldn’t load what it is doing now.',
  /** While the connection notice tells why, and tries again. */
  notOnPhone: 'Not saved on this phone. It shows here when you are back online.',
  notYet: 'Not loaded yet. It loads once you are signed in.',
} as const;

export const moreWaitingText = (count: number) => `+${count} more waiting`;

const workWord = { running: 'Running', waiting: 'Waiting', unknown: 'Unknown state' } as const;

/**
 * One task as Now shows it: its issue, its title, then its state and since when. A saved copy tells the state alone.
 */
export const taskText = (
  task: KeptTask,
  kind: 'running' | 'waiting' | 'unknown',
  now: number,
  saved: boolean,
) => {
  const word = kind === 'running' && task.state === 'dispatched' ? 'Starting' : workWord[kind];
  const [started, created] = [startedAt(task), createdAt(task)];
  const detail = () => {
    if (saved) return word;
    if (kind === 'running')
      return started === undefined ? word : `${word} · started ${agoText(started, now)}`;
    if (created === undefined) return word;
    const since = sinceText(created, now);
    // A state the app does not know may not be a wait, so only the task's age is told.
    return kind === 'unknown' || since === 'now'
      ? `${word} · created ${agoText(created, now)}`
      : `${word} ${since}`;
  };
  return {
    id: task.id,
    short: task.issue?.identifier,
    title: taskTitle(task),
    detail: detail(),
  };
};

/**
 * The runtime in About: its tool, its computer and its state. A computer whose own name is not known goes by the name of
 * its first tool, which is said once when that is this one.
 */
export const runtimeText = (tool: string, computer: string, state: string) => {
  const word = state === 'online' ? 'Online' : state === 'offline' ? 'Offline' : 'Unknown';
  const place = tool === computer ? tool : `${tool} · ${computer}`;
  return `${place} · ${word}`;
};
