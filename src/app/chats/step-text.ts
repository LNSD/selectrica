import type { Step } from '../../services/chat-steps';

// What a step is called: a verb and what it acted on. The tools are those of the agent programs a computer can run, each by
// the names it gives them; any other keeps its own.

interface Verbs {
  /** The whole activity, on the line over the steps. */
  readonly activity: string;
  readonly doing: string;
  readonly did: string;
}

const ran: Verbs = { activity: 'Running command', doing: 'Running', did: 'Ran' };
const read: Verbs = { activity: 'Reading file', doing: 'Reading', did: 'Read' };
const edited: Verbs = { activity: 'Editing file', doing: 'Editing', did: 'Edited' };
const wrote: Verbs = { activity: 'Writing file', doing: 'Writing', did: 'Wrote' };
const searched: Verbs = {
  activity: 'Searching files',
  doing: 'Searching for',
  did: 'Searched for',
};
const opened: Verbs = { activity: 'Reading web page', doing: 'Opening', did: 'Opened' };
const lookedUp: Verbs = {
  activity: 'Searching the web',
  doing: 'Searching the web for',
  did: 'Searched the web for',
};
const planned: Verbs = { activity: 'Planning', doing: 'Planning', did: 'Planned' };
const asked: Verbs = {
  activity: 'Working with a helper',
  doing: 'Asking a helper',
  did: 'Asked a helper',
};
const usedSkill: Verbs = { activity: 'Using a skill', doing: 'Using skill', did: 'Used skill' };

/** By the tool's name in small letters, without what stands between its words. */
const verbsOf: { readonly [tool: string]: Verbs } = {
  bash: ran,
  shell: ran,
  terminal: ran,
  execcommand: ran,
  runcommand: ran,
  executecode: ran,
  read,
  readfile: read,
  edit: edited,
  multiedit: edited,
  editfile: edited,
  patch: edited,
  patchapply: edited,
  applypatch: edited,
  notebookedit: edited,
  write: wrote,
  writefile: wrote,
  grep: searched,
  glob: searched,
  search: searched,
  searchfiles: searched,
  webfetch: opened,
  webextract: opened,
  websearch: lookedUp,
  todowrite: planned,
  agent: asked,
  task: asked,
  delegatetask: asked,
  skill: usedSkill,
};

const thought: Verbs = { activity: 'Thinking', doing: 'Thinking', did: 'Thought' };
const said: Verbs = { activity: 'Writing', doing: 'Writing', did: 'Said' };
const wentWrong: Verbs = { activity: 'Handling an error', doing: 'Error', did: 'Error' };

/** For what is no use of a tool. */
const ownVerbs = { thought, words: said, error: wentWrong } as const;

const unnamedTool = 'Tool';

const verbs = (step: Step): Verbs => {
  if (step.kind !== 'tool') return ownVerbs[step.kind];
  const name = step.tool.trim() || unnamedTool;
  const its = name.toLowerCase().replace(/[^a-z]/g, '');
  return Object.hasOwn(verbsOf, its) && verbsOf[its] !== undefined
    ? verbsOf[its]
    : { activity: name, doing: name, did: name };
};

/** What the agent does now, for the line over its steps. */
export const activityText = (step: Step) => verbs(step).activity;

/** The names that tools give what they act on, the most telling first. */
const targets = [
  'command',
  'cmd',
  'file_path',
  'path',
  'notebook_path',
  'pattern',
  'query',
  'url',
  'skill',
  'description',
  'prompt',
] as const;

/** A command can be sent as its words. */
const written = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value.trim() || undefined;
  return Array.isArray(value) && value.length > 0 && value.every((word) => typeof word === 'string')
    ? value.join(' ')
    : undefined;
};

const targetOf = (step: Step) => {
  if (step.isHidden) return undefined;
  if (step.kind !== 'tool') return step.text.trim() || undefined;
  for (const name of targets) {
    const target = written(step.input[name]);
    if (target !== undefined) return target;
  }
  return undefined;
};

/** One line of a text of many. */
const firstLine = (text: string) => text.split('\n', 1)[0]?.trim();

/** A step in one row. */
export const stepLine = (step: Step, isCurrent: boolean) => {
  const { doing, did } = verbs(step);
  const target = targetOf(step);
  return {
    verb: isCurrent ? doing : did,
    target: target === undefined ? undefined : firstLine(target),
    isCode: step.kind === 'tool',
  };
};

/** All that a step ran, as text; undefined when nothing is known of it. */
export const ranText = (step: Step): string | undefined => {
  if (step.kind !== 'tool') return step.text.trim() || undefined;
  const given = Object.entries(step.input).filter(([name]) => name !== 'description');
  const [only] = given;
  if (only === undefined) return undefined;
  const plain = written(only[1]);
  if (given.length === 1 && plain !== undefined) return plain;
  return given
    .map(([name, value]) => `${name}: ${written(value) ?? JSON.stringify(value)}`)
    .join('\n');
};
