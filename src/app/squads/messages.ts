import { handoffLimits } from '../../client/squads';
import type { MarkedLine } from '../../design/squad';
import type { KeptIssue } from '../../services/squads';
import { agoText } from '../agents/work-messages';
import { attentionText, workingText } from '../team/messages';
import { timeOrDate } from '../when';

// Every text of the squads, in one place so a later change can revise the wording at once. What a member is said to be
// doing is in the words of the Agents list.

/** The list's title, the name of the tile that opens it, and the title over a squad's page. */
export const squadsTitle = 'Squads';

export const loadingSquadsText = 'Loading squads…';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText = 'Squads have not been loaded yet. They load once you are signed in.';

export const noSquads = {
  title: 'No squads in this workspace',
  body: 'A squad is a group of agents that works an issue together under a leader. Squads created in Multica will appear here.',
  tile: 'No squads',
} as const;

/** A list with entries, none of which this app could read, in one line. */
export const unreadableSquadsText = 'Squads could not be shown';

export const squadsText = (count: number) => `${count} ${count === 1 ? 'squad' : 'squads'}`;

const membersText = (count: number) =>
  count === 0 ? 'No members' : `${count} ${count === 1 ? 'member' : 'members'}`;

/**
 * Who leads a squad and how many it has: "Led by Dev Dispatcher · 5 members". A `leader` of null is one the Agents list
 * does not have, and undefined one that cannot be told yet.
 */
export const aboutText = (leader: string | null | undefined, count: number) =>
  leader === undefined
    ? membersText(count)
    : `Led by ${leader ?? 'an agent not shown'} · ${membersText(count)}`;

/** How many members need a person and how many work; none when neither has any. */
export const stateLine = (
  { attention, working }: { readonly attention: number; readonly working: number },
  saved: boolean,
): MarkedLine | undefined => {
  if (attention === 0 && working === 0) return undefined;
  return {
    kind: saved ? 'saved' : attention > 0 ? 'warning' : 'working',
    text: [
      ...(attention > 0 ? [attentionText(attention)] : []),
      ...(working > 0 ? [workingText(working)] : []),
    ].join(' · '),
  };
};

const spoken = (text: string) => text.replaceAll(' · ', ', ');

/** Sentences of a control's name, without the parts it does not have. */
const sentences = (parts: ReadonlyArray<string | undefined>) =>
  parts
    .filter((part) => part !== undefined)
    .map((part) => (/[.!?…]$/.test(part) ? part : `${part}.`))
    .join(' ');

/** What a squad's row is called: its name, who leads it, what its members are doing, then its description. */
export const squadRowName = (
  title: string,
  about: string,
  state: MarkedLine | undefined,
  description: string | undefined,
) => sentences([title, spoken(about), state && spoken(state.text), description]);

/** What a member's row says: the name and status, the role, then what it is on. */
export const memberRowName = (
  title: string,
  status: string | undefined,
  more: ReadonlyArray<string | undefined>,
  line: MarkedLine | undefined,
) =>
  sentences([
    status === undefined ? title : `${title}, ${status}`,
    ...more.map((part) => part && spoken(part)),
    line && spoken([line.text, line.aside].filter((part) => part !== undefined).join(', ')),
  ]);

const leaderText = 'Leader';

/**
 * An agent's role as somebody wrote it, after "Leader" for the one that leads; the server writes "leader" for that one.
 */
export const roleText = (role: string, leads: boolean) => {
  if (!leads) return role === '' ? undefined : role;
  return role === '' || role.toLowerCase() === 'leader' ? leaderText : `${leaderText} · ${role}`;
};

export const personText = (role: string) => (role === '' ? 'Person' : `Person · ${role}`);
export const personNotShownText = 'Person not shown';

export const agentNotShown = {
  title: 'Agent not shown',
  body: 'It may be archived or private.',
  /** The same while the agents never loaded, so the list does not say that it lacks this one. */
  notLoaded: 'The agents have not been loaded yet.',
} as const;

export const pageText = {
  members: 'Members',
  noMembers: 'No members yet. Members are added in Multica.',
  membersFailed: 'The members could not be loaded.',
  /** Over the members as they were last read. */
  membersStale: 'The members could not be refreshed.',
  handoff: 'How work moves',
  instructions: 'Instructions',
  noInstructions: 'No instructions',
  leftOut:
    'The instructions are not saved on this phone. They show here after the squads next load.',
  showAll: 'Show all',
} as const;

export const workText = {
  title: 'Latest issues',
  none: 'No issue has been given to this squad yet.',
  loading: 'Loading the latest issues…',
  notLoaded: 'Couldn’t load the latest issues.',
  notOnPhone: 'Not saved on this phone. It shows here when you are back online.',
  notYet: 'Not loaded yet. It loads once you are signed in.',
} as const;

/**
 * A status as the server names it. A built-in one comes as its key alone, whose words are read out of it: "in_progress"
 * is "In progress".
 */
const statusText = (status: KeptIssue['status']) => {
  if ('name' in status) return status.name;
  const words = status.builtIn.replaceAll('_', ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/**
 * An issue as a row of the latest ones, with when it changed. From a `saved` copy that is the time or the date itself,
 * as how long ago it was would go on counting from what may be out of date.
 */
export const workRow = (
  { key, title, status, changedAt }: KeptIssue,
  now: number,
  saved: boolean,
) => {
  const short = `${key} · ${statusText(status)}`;
  const aside =
    changedAt === undefined ? undefined : (saved ? timeOrDate : agoText)(changedAt, now);
  return {
    name: sentences([spoken(short), aside && `changed ${aside}`, title]),
    short,
    title,
    aside,
  };
};

/**
 * How work moves in a squad, as a statement: the mode in force and, where members hand off directly, what limits it.
 */
export const handoffText = (mode: string | undefined, leader: string | undefined) => {
  switch (mode) {
    case 'direct':
      return {
        title: 'Members hand off directly',
        body: `${leader ?? 'The leader'} assigns the first step. After that, each member passes the issue to the next one.`,
        limits: {
          title: 'Limits',
          items: [
            `Two members can pass an issue back and forth ${handoffLimits.backAndForth} times.`,
            `An issue can change hands ${handoffLimits.inADay} times in 24 hours.`,
            `Past a limit, after a failed run or when no next member is named, the issue goes back to ${leader ?? 'the leader'}.`,
          ],
        },
      };
    case 'leader':
      return {
        title: 'The leader assigns every step',
        body: `Each member’s reply returns to ${leader ?? 'the leader'}, who picks the next step.`,
      };
    default:
      return {
        title: 'Not known',
        body: 'This version of the app does not know the way this squad hands work on.',
      };
  }
};

/** An open squad the list no longer has, or has in a form this app cannot read. */
export const squadGoneText = 'This squad is no longer in the workspace.';
export const squadUnreadableText =
  'This squad could not be shown. It may have changed on the server.';
export const backToSquadsLabel = 'Back to squads';
