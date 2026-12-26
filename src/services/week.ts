import { Context, Layer, Schema } from 'effect';
import { type AgentDay, readActivity } from '../client/agent-activity';
import { AgentId } from '../client/agents';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { type ListView, makeWorkspaceList, type WorkspaceList } from './workspace-list';

/** How many days the week card covers, the current one included. */
const weekLength = 7;
const dayLength = 24 * 60 * 60 * 1000;

/** The runs of one agent that ended on one UTC day, as the phone keeps them (adr-014 decision 15). */
const KeptDay = Schema.Struct({
  agent: AgentId,
  /** The UTC day, counted from 1 January 1970. */
  day: Schema.Number,
  /** Every run that ended, cancelled ones included. */
  total: Schema.Number,
  finished: Schema.Number,
  failed: Schema.Number,
  /** The durations of `timed` of those runs added up, in milliseconds. */
  duration: Schema.Number,
  timed: Schema.Number,
});
export type KeptDay = typeof KeptDay.Type;

/** The last week of one workspace's agents and when it loaded, as the agents' `Copy` is. */
const Copy = Schema.Struct({
  days: Schema.Array(KeptDay),
  /** How many entries could not be read. Any may be a day of any agent, so no sum can then be trusted. */
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type WeekCopy = typeof Copy.Type;

const utcDay = (at: number) => Math.floor(at / dayLength);

/**
 * The last day of the week that `at` is in: its UTC day, or a later one that already has runs, as when the phone's clock
 * is behind the server's.
 */
const lastDay = (days: ReadonlyArray<KeptDay>, at: number) =>
  days.reduce((last, { day }) => Math.max(last, day), utcDay(at));

/** The days of the last week, each agent's once. The rest of what the server sends is not kept. */
export const toCopy = (
  entries: ReadonlyArray<AgentDay | UnreadableItem>,
  loadedAt: number,
): WeekCopy => {
  const days = new Map<string, KeptDay>();
  for (const entry of entries) {
    if (isUnreadable(entry)) continue;
    const day = utcDay(Date.parse(entry.bucket_at));
    const key = `${entry.agent_id}/${day}`;
    if (days.has(key)) continue;
    days.set(key, {
      agent: entry.agent_id,
      day,
      total: entry.task_count,
      finished: entry.completed_count,
      failed: entry.failed_count,
      duration: entry.duration_ms,
      timed: entry.duration_count,
    });
  }
  const all = [...days.values()];
  const last = lastDay(all, loadedAt);
  return {
    days: all.filter(({ day }) => day > last - weekLength),
    unreadable: entries.filter(isUnreadable).length,
    loadedAt,
  };
};

/** How an agent's last seven days went. */
export interface Week {
  /** How many runs ended. */
  readonly total: number;
  /** The whole percent of the finished and failed runs that finished, rounded down so that only all of them read as 100. Absent when none did either. */
  readonly succeeded?: number;
  /** The mean time a run took, in milliseconds. Absent when none has a known time. */
  readonly average?: number;
  /** One entry for each day, oldest first, a day without runs included. */
  readonly days: ReadonlyArray<{ readonly total: number; readonly failed: number }>;
}

/** The week of `agent` that ends on the UTC day of `at`. */
export const weekOf = ({ days }: Pick<WeekCopy, 'days'>, agent: AgentId, at: number): Week => {
  const last = lastDay(days, at);
  const week = Array.from({ length: weekLength }, (_, index) => last - weekLength + 1 + index);
  const own = days.filter((entry) => entry.agent === agent && week.includes(entry.day));
  const sum = (count: (entry: KeptDay) => number) =>
    own.reduce((total, entry) => total + count(entry), 0);
  const finished = sum((entry) => entry.finished);
  const decided = finished + sum((entry) => entry.failed);
  const timed = sum((entry) => entry.timed);
  return {
    total: sum((entry) => entry.total),
    ...(decided === 0 ? {} : { succeeded: Math.floor((finished * 100) / decided) }),
    ...(timed === 0 ? {} : { average: sum((entry) => entry.duration) / timed }),
    days: week.map((day) => {
      const { total, failed } = own.find((entry) => entry.day === day) ?? { total: 0, failed: 0 };
      return { total, failed };
    }),
  };
};

export type WeekView = ListView<WeekCopy>;

export class WeekList extends Context.Service<
  WeekList,
  Pick<WorkspaceList<WeekCopy>, 'view' | 'refresh'>
>()('week/WeekList') {}

/**
 * The kinds of live event after which a day's counts, or whose this person may see, may differ.
 *
 * @server since Multica v0.1.8
 */
const reloadKinds = ['task', 'agent'];

/**
 * What says that a run goes on, and an agent's state, which changes with each run. None ends a run, which its own event
 * tells.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-004 decision 34)
 */
const quietTypes = [
  'task:queued',
  'task:coalesced',
  'task:dispatch',
  'task:running',
  'task:waiting_local_directory',
  'task:message',
  'task:progress',
  'task:usage',
  'task:owner_completed',
  'agent:status',
];

/** The last seven days of the chosen workspace's agents, kept and kept current as every such list is. */
export const layer = Layer.effect(
  WeekList,
  makeWorkspaceList({
    name: 'week',
    record: { key: 'week', schema: Copy },
    read: readActivity,
    toCopy,
    reloadKinds,
    quietTypes,
    retriesFirstLoad: true,
  }),
);
