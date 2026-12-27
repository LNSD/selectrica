import { Option } from 'effect';
import { taskPlace } from '../../client/tasks';
import type { AgentStatus } from '../../design/status';
import type { Kept } from '../../services/agents';
import { type Computer, toolOf } from '../../services/computers';
import type { KeptTask } from '../../services/tasks';
import { agentWord, tellsNoState } from './word';

/** An agent's tasks that are not over, by where they stand, the longest running and the longest waiting first. */
export interface Work {
  readonly running: ReadonlyArray<KeptTask>;
  readonly waiting: ReadonlyArray<KeptTask>;
  /** In a state this app does not know, so neither running nor waiting is claimed of them. */
  readonly unknown: ReadonlyArray<KeptTask>;
}

const timeOf = (at: string | undefined) => {
  const time = at === undefined ? Number.NaN : Date.parse(at);
  return Number.isNaN(time) ? undefined : time;
};
/** When a task started and when it was created, in milliseconds; undefined when the server did not say. */
export const startedAt = ({ started }: KeptTask) => timeOf(started);
export const createdAt = ({ created }: KeptTask) => timeOf(created);

/** The earliest first; one with no time last. */
const byTime = (time: (task: KeptTask) => number | undefined) => (a: KeptTask, b: KeptTask) => {
  const [first = Number.MAX_VALUE, second = Number.MAX_VALUE] = [time(a), time(b)];
  return first - second || (a.id < b.id ? -1 : 1);
};

export const workOf = (agent: Kept, tasks: ReadonlyArray<KeptTask>): Work => {
  const own = tasks.filter((task) => task.agent === agent.id);
  const at = (place: 'running' | 'waiting' | undefined) =>
    own.filter(({ state }) => taskPlace(state) === place);
  return {
    running: at('running').sort(byTime(startedAt)),
    waiting: at('waiting').sort(byTime(createdAt)),
    unknown: at(undefined).sort(byTime(createdAt)),
  };
};

/** Whether an agent has no task that is not over; false while that is not known. */
export const hasNoWork = (work: Work | undefined) =>
  work !== undefined && work.running.length + work.waiting.length + work.unknown.length === 0;

/** The runtime an agent is on, as far as this person may know it. */
export interface RuntimeNow {
  /** `online`, `offline`, or a state the app does not know, as sent. */
  readonly state: string;
  /** What only the runtime's own entry tells, absent for one this person may not see. */
  readonly seen?: {
    readonly computer: string;
    /** The tool's name. */
    readonly tool: string;
    /** The server's word for the kind of tool, when it gave one. */
    readonly kind: string | undefined;
    readonly at: number | undefined;
  };
}

/** Why an agent needs a person. */
export type Reason =
  | { readonly why: 'no-runtime' }
  | { readonly why: 'runtime-away'; readonly runtime: RuntimeNow }
  | { readonly why: 'failed' }
  | { readonly why: 'blocked' };

export type Standing =
  | { readonly group: 'attention'; readonly reason: Reason }
  | { readonly group: 'working' }
  | { readonly group: 'idle' };
export type Group = Standing['group'];

/** What a word alone says needs a person. */
const wordReason: { readonly [S in AgentStatus]?: Reason } = {
  failed: { why: 'failed' },
  blocked: { why: 'blocked' },
};

/**
 * The group an agent is in. What a person can act on comes first: a missing runtime, then one that is away while tasks
 * wait for it, then the agent's own word. `work` is undefined while the tasks were never loaded, and the agent list alone
 * decides. `runtime` is undefined when nothing tells its state, which is never taken for being away. A guest's reduced
 * entry tells nothing, not even that there is no runtime.
 */
export const standingOf = (
  agent: Kept,
  runtime: RuntimeNow | undefined,
  work: Work | undefined,
): Standing => {
  if (tellsNoState(agent)) return { group: 'idle' };
  if (!agent.bound) return { group: 'attention', reason: { why: 'no-runtime' } };
  if (runtime !== undefined && runtime.state !== 'online' && (work?.waiting.length ?? 0) > 0)
    return { group: 'attention', reason: { why: 'runtime-away', runtime } };
  const word = agentWord(agent);
  const reason = wordReason[word];
  if (reason !== undefined) return { group: 'attention', reason };
  const works = work === undefined ? word === 'working' : work.running.length > 0;
  return { group: works ? 'working' : 'idle' };
};

/** The status an agent shows by its name: that it waits for its computer, or else its own word. */
export const statusOf = ({ agent, standing }: Pick<AgentNow, 'agent' | 'standing'>): AgentStatus =>
  standing.group === 'attention' && standing.reason.why === 'runtime-away'
    ? 'waiting'
    : agentWord(agent);

/** The groups in the order the list shows them. */
const groupOrder: ReadonlyArray<Group> = ['attention', 'working', 'idle'];

/** The items of each group that has any, each group in the order the items came. */
export const inGroups = <A extends { readonly standing: Standing }>(items: ReadonlyArray<A>) =>
  groupOrder
    .map((group) => ({ group, items: items.filter(({ standing }) => standing.group === group) }))
    .filter(({ items }) => items.length > 0);

/** An agent's runtime from its own entry, or else from what the agent list says of it; undefined when neither tells. */
const runtimeOf = (agent: Kept, computers: ReadonlyArray<Computer>): RuntimeNow | undefined => {
  const found = Option.getOrUndefined(toolOf(computers, agent.runtime));
  if (found !== undefined) {
    const { tool, computer } = found;
    return {
      state: tool.status,
      seen: {
        computer: computer.name,
        tool: tool.name,
        kind: Option.getOrUndefined(tool.kind),
        at: Option.getOrUndefined(tool.lastSeen),
      },
    };
  }
  switch (agent.availability) {
    case 'online':
      return { state: 'online' };
    case 'offline':
    case 'unstable':
      return { state: 'offline' };
    default:
      return undefined;
  }
};

/** What the agent list, the tasks and the computers together say of one agent. */
export interface AgentNow {
  readonly agent: Kept;
  readonly runtime: RuntimeNow | undefined;
  /** Undefined while the tasks were never loaded. */
  readonly work: Work | undefined;
  readonly standing: Standing;
  /** Whether `standing`, and what is said of it, may be out of date. */
  readonly saved: boolean;
}

/** Which of the lists behind what is said of an agent may be out of date. */
interface Saved {
  readonly agents: boolean;
  readonly tasks: boolean;
  readonly computers: boolean;
}

/**
 * What the three lists together say of `agent`. `tasks` is undefined while they were never loaded. What is said is saved
 * when a list it rests on is: the computers count only when the state of a runtime this person may see is the reason.
 */
export const agentNow = (
  agent: Kept,
  {
    computers,
    tasks,
    saved,
  }: {
    readonly computers: ReadonlyArray<Computer>;
    readonly tasks: ReadonlyArray<KeptTask> | undefined;
    readonly saved: Saved;
  },
): AgentNow => {
  const runtime = runtimeOf(agent, computers);
  const work = tasks === undefined ? undefined : workOf(agent, tasks);
  const standing = standingOf(agent, runtime, work);
  const restsOnComputers =
    standing.group === 'attention' &&
    standing.reason.why === 'runtime-away' &&
    runtime?.seen !== undefined;
  return {
    agent,
    runtime,
    work,
    standing,
    saved:
      (tasks !== undefined && saved.tasks) ||
      (standing.group === 'attention' && saved.agents) ||
      (restsOnComputers && saved.computers),
  };
};
