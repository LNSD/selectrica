import type { TaskMessage } from '../client/task-messages';
import type { TaskId } from '../client/tasks';
import { timeOf } from './autopilots';

/** One thing an agent did for a reply, in the order it did them. */
export type Step = {
  /** Its place among the entries of the task, which never changes. */
  readonly key: number;
  /** The agent keeps what this step ran and gave back from this person. */
  readonly isHidden: boolean;
} & (
  | {
      readonly kind: 'tool';
      /** The tool's own name, as sent. */
      readonly tool: string;
      /** What it was given, by the tool's own names. */
      readonly input: { readonly [name: string]: unknown };
      /** What came back; undefined until it did, and for a tool that told nothing of it. */
      readonly output: { readonly text: string; readonly isCut: boolean } | undefined;
    }
  /** What the agent thought, wrote between two tools, or said went wrong. */
  | { readonly kind: 'thought' | 'words' | 'error'; readonly text: string }
);

/** What an agent did for a reply, and the answer it writes after that. */
export interface Work {
  readonly steps: ReadonlyArray<Step>;
  /** What it writes now; empty until it does, as long as it still uses tools. */
  readonly answer: string;
  /** When it began to write that. */
  readonly answeredAt: number | undefined;
}

const outputOf = ({ output, output_truncated }: TaskMessage) => ({
  text: output ?? '',
  isCut: output_truncated === true,
});

/** A use that waits for what it gave back: where its step is, its tool, and the ID that ties the two when it has one. */
interface OpenUse {
  readonly at: number;
  readonly step: Extract<Step, { kind: 'tool' }>;
  readonly call: string | undefined;
}

/**
 * The use a result is of: the one with its ID when both have one, or else the first that waits for the same tool. A result
 * that names no tool is of the first that waits. Undefined when its use never came.
 */
const matchingUse = (open: ReadonlyArray<OpenUse>, { call_id, tool }: TaskMessage) =>
  open.find(({ step, call }) => {
    if (call_id && call !== undefined) return call === call_id;
    return !tool || step.tool === tool;
  });

/**
 * What the entries of a task tell. A tool and what it gave back are one step. The words after everything else are the
 * answer being written: the server marks neither words nor the end of the steps, and words that a tool then follows turn
 * out to be a step.
 */
export const workOf = (entries: ReadonlyArray<TaskMessage>): Work => {
  const steps: Array<Step> = [];
  const open: Array<OpenUse> = [];
  let answeredAt: number | undefined;
  for (const entry of entries) {
    const { seq: key, type, tool, content } = entry;
    const isHidden = entry.details_hidden === true;
    const last = steps.at(-1);
    if (type === 'tool_use') {
      const step = {
        key,
        isHidden,
        kind: 'tool',
        tool: tool ?? '',
        input: entry.input ?? {},
        output: undefined,
      } as const;
      open.push({ at: steps.length, step, call: entry.call_id || undefined });
      steps.push(step);
    } else if (type === 'tool_result') {
      const output = outputOf(entry);
      const use = matchingUse(open, entry);
      if (use === undefined) {
        steps.push({ key, isHidden, kind: 'tool', tool: tool ?? '', input: {}, output });
      } else {
        open.splice(open.indexOf(use), 1);
        steps[use.at] = { ...use.step, isHidden: use.step.isHidden || isHidden, output };
      }
    } else if (type === 'text' || type === 'thinking' || type === 'error') {
      const kind = type === 'text' ? 'words' : type === 'thinking' ? 'thought' : 'error';
      const text = content ?? '';
      // The computer sends one text in several entries as it grows.
      if (kind !== 'error' && last?.kind === kind)
        steps[steps.length - 1] = {
          ...last,
          isHidden: last.isHidden || isHidden,
          text: last.text + text,
        };
      else if (text.trim() !== '' || isHidden) {
        steps.push({ key, isHidden, kind, text });
        if (kind === 'words') answeredAt = timeOf(entry.created_at);
      }
    }
  }
  const last = steps.at(-1);
  return last?.kind === 'words' && !last.isHidden
    ? { steps: steps.slice(0, -1), answer: last.text.trim(), answeredAt }
    : { steps, answer: '', answeredAt: undefined };
};

/** The entries held with those that came, each once and in order. */
export const withEntries = (
  held: ReadonlyArray<TaskMessage>,
  came: ReadonlyArray<TaskMessage>,
): ReadonlyArray<TaskMessage> => {
  const known = new Set(held.map(({ seq }) => seq));
  const fresh = came.filter(({ seq }) => !known.has(seq));
  return fresh.length === 0 ? held : [...held, ...fresh].sort((a, b) => a.seq - b.seq);
};

/** What is held of the work of one task. */
export interface HeldWork extends Work {
  readonly entries: ReadonlyArray<TaskMessage>;
  /** The last entry that a request brought. Any after it came as events, among which one can be missing. */
  readonly readUpTo: number | undefined;
  /** Whether all of it was read after the task was over. */
  readonly isWhole: boolean;
  readonly loading: boolean;
  readonly failed: boolean;
}

export const noWork: HeldWork = {
  steps: [],
  answer: '',
  answeredAt: undefined,
  entries: [],
  readUpTo: undefined,
  isWhole: false,
  loading: false,
  failed: false,
};

export const addEntries = (held: HeldWork, came: ReadonlyArray<TaskMessage>): HeldWork => {
  const entries = withEntries(held.entries, came);
  return entries === held.entries ? held : { ...held, ...workOf(entries), entries };
};

/** The work of each task whose steps were read, or told of, since the page opened. */
export type Works = ReadonlyMap<TaskId, HeldWork>;
