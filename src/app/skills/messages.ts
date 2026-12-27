import { dayWithOtherYear } from '../when';

// Every text of the skills, in one place so a later change can revise the wording at once.

/** The screen's title, and the name of the button that opens it. */
export const skillsTitle = 'Skills';
/** The title of one skill's screen, whose name heads what is under it. */
export const skillTitle = 'Skill';

export const loadingSkillsText = 'Loading skills…';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText = 'Skills have not been loaded yet. They load once you are signed in.';

/** A complete list with no skill in it. */
export const noSkills = {
  title: 'No skills in this workspace',
  body: 'Skills are created in Multica on the web or from a computer, not from this app.',
} as const;

/** The same in one line, for the button that opens the list. */
export const noSkillsText = 'No skills';

/** A list with entries, none of which this app could read, in one line. */
export const unreadableSkillsText = 'Skills could not be shown';

export const skillsText = (count: number) => `${count} ${count === 1 ? 'skill' : 'skills'}`;

export const notUsedText = 'Not used by any agent';
/** In its place when the agents the phone holds are too old, or tell too little, to say so. */
export const usersNotKnownText = 'Agents that use it are not known yet';

/** What a skill is for, to draw on two lines, where a line break of its own would waste one; none when nobody wrote it. */
export const shortDescription = (description: string | undefined) =>
  description?.replace(/\s+/g, ' ').trim() || undefined;

/** The parts of one skill's screen. */
export const detailText = { usedBy: 'Used by', showAll: 'Show all' } as const;

/** What is under a skill's name: how many agents use it, or no count when that is not known. */
export const headingLine = (agents: number | undefined) => {
  if (agents === undefined) return skillTitle;
  const count = agents === 0 ? 'No agents' : `${agents} ${agents === 1 ? 'agent' : 'agents'}`;
  return `${skillTitle} · ${count}`;
};

export const showAllAgentsText = (count: number) => `Show all ${count} agents`;

/** The agents that have the skill and do not use it: "Turned off for Scout, Tester and Watchdog." */
export const turnedOffText = (names: ReadonlyArray<string>) => {
  const last = names.at(-1) ?? '';
  const others = names.slice(0, -1).join(', ');
  return `Turned off for ${others === '' ? last : `${others} and ${last}`}.`;
};

/** The day a skill was last changed: "Updated today", "Updated 18 Dec", or "Updated 18 Dec 2025" in another year. */
export const updatedText = (at: number, now: number) => `Updated ${dayWithOtherYear(at, now)}`;

const sources = new Map([
  ['github', 'GitHub'],
  ['skills_sh', 'Skills.sh'],
  ['clawhub', 'ClawHub'],
  ['runtime_local', 'a computer'],
]);

/** Where a skill was imported from; undefined for one made in Multica, and for a source this app does not know. */
export const importedText = (origin: string | undefined) => {
  const source = sources.get(origin ?? '');
  return source === undefined ? undefined : `Imported from ${source}`;
};

/** An open skill the list no longer has, or may have in a form this app cannot read. */
export const skillGoneText = 'This skill is no longer available to you.';
export const skillUnreadableText =
  'This skill could not be shown. It may have changed on the server.';
export const backToSkillsLabel = 'Back to skills';
