import { Context, Layer, Schema } from 'effect';
import {
  type Allowance,
  type Autopilot,
  AutopilotId,
  readAllowance,
  readAutopilots,
} from '../client/autopilots';
import { ProjectId } from '../client/projects';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { makeWorkspaceList, type WorkspaceList } from './workspace-list';

/**
 * An autopilot as the phone keeps it (adr-014 decision 15). A value is absent when the server gave none, and a time when
 * it is not one. Its prompt is not among them.
 */
const Kept = Schema.Struct({
  id: AutopilotId,
  title: Schema.String,
  /** The state as sent, unknown values included. */
  status: Schema.String,
  /** Why the server stopped it, as sent. */
  stopReason: Schema.optionalKey(Schema.String),
  /** Who runs it; `kind` is as sent. */
  runner: Schema.optionalKey(
    Schema.Struct({ kind: Schema.optionalKey(Schema.String), id: Schema.String }),
  ),
  lastRunAt: Schema.optionalKey(Schema.Number),
  /** How the last run stands, as sent. */
  lastRun: Schema.optionalKey(Schema.String),
  nextRunAt: Schema.optionalKey(Schema.Number),
  /** The kinds of its enabled triggers, as sent; empty when the server named none. */
  triggers: Schema.Array(Schema.String),
  /** What each run does, as sent. */
  mode: Schema.optionalKey(Schema.String),
  project: Schema.optionalKey(ProjectId),
  /** Who made it; `kind` is as sent. */
  creator: Schema.optionalKey(
    Schema.Struct({ kind: Schema.optionalKey(Schema.String), id: Schema.String }),
  ),
  createdAt: Schema.optionalKey(Schema.Number),
});
export type KeptAutopilot = typeof Kept.Type;

/** The autopilots of one workspace, and when they loaded. */
const Copy = Schema.Struct({
  autopilots: Schema.Array(Kept),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type AutopilotCopy = typeof Copy.Type;

/** A time as sent, in milliseconds; undefined when it is not one. */
export const timeOf = (sent: string | null | undefined) => {
  const at = Date.parse(sent ?? '');
  return Number.isNaN(at) ? undefined : at;
};

const keep = (autopilot: Autopilot): KeptAutopilot => {
  const { id, title, status, pause_reason, assignee_type, assignee_id } = autopilot;
  const { execution_mode, project_id, created_by_type, created_by_id } = autopilot;
  const lastRunAt = timeOf(autopilot.last_run_at);
  const nextRunAt = timeOf(autopilot.next_run_at);
  const createdAt = timeOf(autopilot.created_at);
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
    ...(execution_mode ? { mode: execution_mode } : {}),
    ...(project_id ? { project: project_id } : {}),
    ...(created_by_id
      ? { creator: { id: created_by_id, ...(created_by_type ? { kind: created_by_type } : {}) } }
      : {}),
    ...(createdAt === undefined ? {} : { createdAt }),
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

/** The autopilots of the chosen workspace, kept and kept current as every such list is. */
export const layer = Layer.effect(
  AutopilotList,
  makeWorkspaceList({
    name: 'autopilot',
    record: { key: 'autopilots', schema: Copy },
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

/**
 * The allowance of the chosen workspace, a load of its own so that the autopilots never wait for it. It is held only
 * while the app runs: adr-014 decision 15 keeps it off the phone.
 */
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
