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

/** How many agents, then how many show each status word that any shows: "5 agents · 2 working · 1 offline". */
export const summaryText = (total: number, counts: WordCounts) =>
  [
    `${total} ${total === 1 ? 'agent' : 'agents'}`,
    ...counts
      .filter(([, count]) => count > 0)
      .map(([word, count]) => `${count} ${word.toLocaleLowerCase()}`),
  ].join(' · ');

/** The summary up to its first status word, for the button that opens the list: "5 agents · 2 working". */
export const launcherText = (total: number, counts: WordCounts) =>
  summaryText(total, counts.filter(([, count]) => count > 0).slice(0, 1));

/** What a row's button is called: the agent's name and status, what it is set up with, then its third line. */
export const agentRowName = (
  name: string,
  status: string,
  { model, effort }: { readonly model: string | undefined; readonly effort: string | undefined },
  line?: { readonly text: string; readonly aside?: string | undefined },
) => {
  const setup = [model, effort === undefined ? undefined : effortText(effort)]
    .filter((part) => part !== undefined)
    .join(', ');
  const more = [line?.text, line?.aside].filter((part) => part !== undefined).join(', ');
  return [`${name}, ${status}`, setup, more].filter((part) => part !== '').join('. ');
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
  created: 'Created',
  skills: 'Skills',
  noSkills: 'No skills',
  instructions: 'Instructions',
  noInstructions: 'No instructions',
  showAll: 'Show all',
  /** They were too long to keep with the list. */
  leftOut:
    'The instructions are not saved on this phone. They show here after the agents next load.',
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

/** The day an agent was created, in the phone's language and time zone. */
export const createdText = (at: Date) =>
  at.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** An open agent the list no longer has, or has in a form this app cannot read. */
export const agentGoneText = 'This agent is no longer in the workspace.';
export const agentUnreadableText =
  'This agent could not be shown. It may have changed on the server.';
export const backToAgentsLabel = 'Back to agents';
