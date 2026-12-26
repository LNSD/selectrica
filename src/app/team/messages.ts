import { launcherParts as agentParts } from '../agents/messages';
import { launcherParts as computerParts } from '../computers/messages';

// Every text of Team home and of the tile that opens it, in one place so a later change can revise the wording at once.
// What an agent or a computer is said to be doing is in the words of its own list.

/** The screen's title, and the name of the tile that opens it. */
export const teamTitle = 'Team';

/** The titles over the tiles of Team home, by what the views behind them hold. */
export const sectionTitles = {
  agents: 'Agents',
  squads: 'Squads',
  resources: 'Resources',
} as const;

export const attentionText = (count: number) =>
  `${count} ${count === 1 ? 'needs' : 'need'} attention`;
export const computersOfflineText = (count: number) =>
  `${count} ${count === 1 ? 'computer' : 'computers'} offline`;
export const workingText = (count: number) => `${count} working`;
/** "5 agents" and "4 computers online", as the tiles of the two lists say it. */
export const agentsText = (count: number) => agentParts(count, [])[0];
export const computersOnlineText = (count: number) => computerParts(count, 0)[0];

export const computersOfflineTitle = 'Computers offline';
/** The count of a group that lists only some of its items. */
export const allText = (count: number) => `All ${count}`;

export const nothingText = {
  title: 'Nothing needs attention',
  /** The same while the computers are not loaded, so nothing is said of them. */
  agentsOnly: 'No agent needs attention',
  noneWorking: 'No agent is working',
  /** In its place when a list has an entry this app could not read, which may need a person. */
  unreadable: 'Some agents or computers could not be shown',
} as const;

/** What a row's button is called: what it names and its state, then its line. */
export const rowName = (
  name: string,
  state: string,
  needsAttention: boolean,
  line?: { readonly text: string; readonly aside?: string | undefined },
) => {
  const standing = needsAttention ? ', needs attention' : '';
  const more = [line?.text.replaceAll(' · ', ', '), line?.aside]
    .filter((part) => part !== undefined)
    .join(', ');
  return `${name}, ${state}${standing}.${more === '' ? '' : ` ${more}.`}`;
};
