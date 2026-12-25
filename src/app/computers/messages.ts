import { timeOrDayAndTime } from '../when';

// Every text of the runtimes, in one place so a later change can revise the wording at once.

/** The screen's title, and the name of the button that opens it. */
export const runtimesTitle = 'Runtimes';

export const loadingRuntimesText = 'Loading runtimes…';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText = 'Runtimes have not been loaded yet. They load once you are signed in.';

/** A complete list with no runtime in it, as a guest's always is. */
export const noRuntimes = {
  title: 'No runtimes in this workspace',
  body: 'Runtimes are added from a computer, not from this app.',
} as const;

/** The owner of the signed-in person's own computer. */
export const ownText = 'You';

/** When an offline computer was last seen: "last seen 09:12" or "last seen yesterday, 18:02". */
export const lastSeenText = (at: number, now: number) => `last seen ${timeOrDayAndTime(at, now)}`;

const agentsText = (count: number) => `${count} ${count === 1 ? 'agent' : 'agents'}`;

export const noAgentsText = 'No agents';
/** In place of a count when the phone does not know which agents the computer has. */
export const agentsNotLoadedText = 'Agents not loaded yet';
export const workingText = (working: number, total: number) =>
  `${working} working · ${agentsText(total)}`;
export const cannotStartText = (total: number) => `${agentsText(total)} cannot start`;
