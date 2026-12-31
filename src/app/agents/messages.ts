// Every text of the agent list, in one place so a later change can revise the wording at once.

/** The screen's title, and the name of the button that opens it. */
export const agentsTitle = 'Agents';

export const loadingAgentsText = 'Loading agents…';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText = 'Agents have not been loaded yet. They load once you are signed in.';

/** A complete list with no agent in it. */
export const noAgents = {
  title: 'No agents in this workspace',
  body: 'Agents created in this workspace in Multica will appear here.',
} as const;

/** A list with entries, none of which this app could read, in one line. */
export const unreadableAgentsText = 'Agents could not be shown';

/** How many agents show each status word, in the order the summary names them. */
export type WordCounts = ReadonlyArray<readonly [word: string, count: number]>;

/** How many agents, then how many show the first status word that any shows, in parts: "5 agents", "2 working". */
export const launcherParts = (
  total: number,
  counts: WordCounts,
): readonly [total: string, ...word: ReadonlyArray<string>] => [
  `${total} ${total === 1 ? 'agent' : 'agents'}`,
  ...counts
    .filter(([, count]) => count > 0)
    .slice(0, 1)
    .map(([word, count]) => `${count} ${word.toLocaleLowerCase()}`),
];

/** What a row's button is called: the agent's name and group, what it is set up with, then its third line. */
export const agentRowName = (
  name: string,
  group: string,
  { tool, model, effort }: Readonly<Record<'tool' | 'model' | 'effort', string | undefined>>,
  line?: { readonly text: string; readonly aside?: string | undefined },
) => {
  const setup = [tool, model, effort === undefined ? undefined : effortText(effort)]
    .filter((part) => part !== undefined)
    .join(', ');
  const more = [line?.text, line?.aside].filter((part) => part !== undefined).join(', ');
  return [`${name}, ${group}`, setup, more].filter((part) => part !== '').join('. ');
};

/** A level of effort where "High" alone would not say what is high: "High effort". */
export const effortText = (level: string) => `${level} effort`;

/** The labels of an agent's details, and what stands for a list or a text the server says is empty. */
export const detailText = {
  about: 'About',
  owner: 'Owner',
  access: 'Access',
  atOnce: 'At once',
  runtime: 'Runtime',
  skills: 'Skills',
  none: 'None',
  instructions: 'Instructions',
  showAll: 'Show all',
} as const;

export const instructionsTexts = {
  loading: 'Loading instructions…',
  notLoaded: 'Couldn’t load the instructions.',
  notOnPhone: 'The instructions are not on this phone yet. They load when you are back online.',
  notYet: 'The instructions are not on this phone yet. They load once you are signed in.',
} as const;

/** Of instructions that loaded before but were too long to keep. */
const leftOutText =
  'The instructions are not saved on this phone. They show here when you are online and signed in.';
export const leftOutTexts = {
  ...instructionsTexts,
  notOnPhone: leftOutText,
  notYet: leftOutText,
} as const;

/** `instructionsTexts` under instructions that loaded before and stay. */
export const olderInstructionsTexts = {
  ...instructionsTexts,
  notLoaded: 'Couldn’t update the instructions.',
  notOnPhone: 'These are the instructions as they were last loaded.',
  notYet: 'These are the instructions as they were last loaded.',
} as const;

/** Beside the title of an agent's skills: how many it uses, and how many it has turned off; nothing when it has none. */
export const skillCountText = (on: number, off: number) => {
  if (off > 0) return `${on} on · ${off} off`;
  return on === 0 ? undefined : `${on}`;
};
export const showAllSkillsText = (count: number) => `Show all ${count} skills`;
export const skillOffText = 'Turned off for this agent';

/** Why one of an agent's skills cannot be opened. */
export const skillClosedText = {
  restricted: 'Shared with some members only. You cannot open it.',
  gone: "Not in this workspace's skills any more.",
} as const;

/** How many tasks an agent may run at the same time. */
export const limitText = (limit: number) => (limit === 1 ? '1 task' : `Up to ${limit} tasks`);

/** Who may use an agent. */
export const accessText = {
  owner: 'Only its owner',
  workspace: 'Everyone in the workspace',
  members: 'Some members',
  teams: 'Some teams',
  membersAndTeams: 'Some members and teams',
  unknown: 'Unknown',
} as const;

/** An open agent the list no longer has, or has in a form this app cannot read. */
export const agentGoneText = 'This agent is no longer in the workspace.';
export const agentUnreadableText =
  'This agent could not be shown. It may have changed on the server.';
export const backToAgentsLabel = 'Back to agents';
