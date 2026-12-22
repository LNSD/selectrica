// Every text of the agent list, in one place so a later change can revise the wording at once.

export const loadingAgentsText = 'Loading agents…';
export const refreshAgentsName = 'Refresh agents';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText = 'Agents have not been loaded yet. They load once you are signed in.';

/** A complete list with no agent in it. */
export const noAgents = {
  title: 'No agents in this workspace',
  body: 'Agents created in this workspace in Multica will appear here.',
} as const;

/** A refresh failed over a dated copy: the copy stays and is marked as possibly out of date. */
export const staleTitle = 'These agents may be out of date.';

/** An agent row's spoken name: the agent, then its status in words. */
export const agentName = (name: string, word: string) => `${name}, ${word}`;

/** How many agents, then how many show each status word that any shows: "5 agents · 2 working · 1 offline". */
export const summaryText = (
  total: number,
  counts: ReadonlyArray<readonly [word: string, count: number]>,
) =>
  [
    `${total} ${total === 1 ? 'agent' : 'agents'}`,
    ...counts
      .filter(([, count]) => count > 0)
      .map(([word, count]) => `${count} ${word.toLocaleLowerCase()}`),
  ].join(' · ');
