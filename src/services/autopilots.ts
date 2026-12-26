import { Context, Layer } from 'effect';
import {
  type Allowance,
  type Autopilot,
  type AutopilotId,
  readAllowance,
  readAutopilots,
} from '../client/autopilots';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { makeWorkspaceList, type WorkspaceList } from './workspace-list';

/** An autopilot as the app holds it. A value is absent when the server gave none, and a time when it is not one. */
export interface KeptAutopilot {
  readonly id: AutopilotId;
  readonly title: string;
  /** The state as sent, unknown values included. */
  readonly status: string;
  /** Why the server stopped it, as sent. */
  readonly stopReason?: string;
  /** Who runs it; `kind` is as sent. */
  readonly runner?: { readonly kind?: string; readonly id: string };
  readonly lastRunAt?: number;
  /** How the last run stands, as sent. */
  readonly lastRun?: string;
  readonly nextRunAt?: number;
  /** The kinds of its enabled triggers, as sent; empty when the server named none. */
  readonly triggers: ReadonlyArray<string>;
}

/** The autopilots of one workspace, and when they loaded. */
export interface AutopilotCopy {
  readonly autopilots: ReadonlyArray<KeptAutopilot>;
  readonly unreadable: number;
  readonly loadedAt: number;
}

const timeOf = (sent: string | null | undefined) => {
  const at = Date.parse(sent ?? '');
  return Number.isNaN(at) ? undefined : at;
};

const keep = (autopilot: Autopilot): KeptAutopilot => {
  const { id, title, status, pause_reason, assignee_type, assignee_id } = autopilot;
  const lastRunAt = timeOf(autopilot.last_run_at);
  const nextRunAt = timeOf(autopilot.next_run_at);
  return {
    id,
    title,
    status,
    ...(pause_reason ? { stopReason: pause_reason } : {}),
    ...(assignee_id
      ? { runner: { id: assignee_id, ...(assignee_type ? { kind: assignee_type } : {}) } }
      : {}),
    ...(lastRunAt === undefined ? {} : { lastRunAt }),
    ...(autopilot.last_run_status ? { lastRun: autopilot.last_run_status } : {}),
    ...(nextRunAt === undefined ? {} : { nextRunAt }),
    triggers: autopilot.trigger_kinds ?? [],
  };
};

/** The autopilots of a successful reply, each once, and how many entries could not be read. */
export const toCopy = (
  { autopilots }: { readonly autopilots: ReadonlyArray<Autopilot | UnreadableItem> },
  loadedAt: number,
): AutopilotCopy => {
  const readable = autopilots.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
  return {
    autopilots: [...new Map(readable.map((entry) => [entry.id, keep(entry)])).values()],
    unreadable: autopilots.length - readable.length,
    loadedAt,
  };
};

export class AutopilotList extends Context.Service<
  AutopilotList,
  Pick<WorkspaceList<AutopilotCopy>, 'view' | 'refresh'>
>()('autopilots/AutopilotList') {}

/** The kind of live event after which an autopilot, or what is left of the allowance, may differ. */
const reloadKinds = ['autopilot'];

/**
 * The autopilots of the chosen workspace, kept current as every such list is, and held only while the app runs: what the
 * phone stores is adr-014 decision 15's to say, and it does not name them.
 */
export const layer = Layer.effect(
  AutopilotList,
  makeWorkspaceList({
    name: 'autopilot',
    read: readAutopilots,
    toCopy,
    reloadKinds,
    retriesFirstLoad: true,
  }),
);

/** Until when the server holds scheduled runs back, absent when it does not. */
export interface AllowanceCopy {
  readonly reachedUntil?: number;
  readonly loadedAt: number;
}

export const toAllowance = ({ reached, reset_at }: Allowance, loadedAt: number): AllowanceCopy => {
  const until = timeOf(reset_at);
  return reached === true && until !== undefined ? { reachedUntil: until, loadedAt } : { loadedAt };
};

export class AutopilotAllowance extends Context.Service<
  AutopilotAllowance,
  Pick<WorkspaceList<AllowanceCopy>, 'view' | 'refresh'>
>()('autopilots/AutopilotAllowance') {}

/** The allowance of the chosen workspace, a load of its own so that the autopilots never wait for it. */
export const allowanceLayer = Layer.effect(
  AutopilotAllowance,
  makeWorkspaceList({
    name: 'autopilot allowance',
    read: readAllowance,
    toCopy: toAllowance,
    reloadKinds,
    retriesFirstLoad: true,
  }),
);
