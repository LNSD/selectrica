import { dayAtTime, timeOrDayAndTime } from '../when';

// Every text of the runtimes, in one place so a later change can revise the wording at once.

/** The screen's title, and the name of the button that opens it. */
export const runtimesTitle = 'Runtimes';
/** The title of one computer's screen, whose name heads what is under it. */
export const runtimeTitle = 'Runtime';

export const loadingRuntimesText = 'Loading runtimes…';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText = 'Runtimes have not been loaded yet. They load once you are signed in.';

/** A complete list with no runtime in it, as a guest's always is. */
export const noRuntimes = {
  title: 'No runtimes in this workspace',
  body: 'Runtimes are added from a computer, not from this app.',
} as const;

/** The same in one line, for the button that opens the list. */
export const noRuntimesText = 'No runtimes';

/** A list with entries, none of which this app could read, in one line. */
export const unreadableRuntimesText = 'Runtimes could not be shown';

/** How many computers, in parts, the offline ones first when there are any: "1 offline", "2 computers" or "2 computers online". */
export const launcherParts = (
  total: number,
  offline: number,
): readonly [string, ...ReadonlyArray<string>] => {
  const computers = `${total} ${total === 1 ? 'computer' : 'computers'}`;
  return offline > 0 ? [`${offline} offline`, computers] : [`${computers} online`];
};

/** The owner of the signed-in person's own computer. */
export const ownText = 'You';

/** When an offline computer was last seen: "last seen 09:12" or "last seen yesterday, 18:02". */
export const lastSeenText = (at: number, now: number) => `last seen ${timeOrDayAndTime(at, now)}`;

/** The same where it starts a line: "Last seen 09:12". */
export const seenLineText = (at: number, now: number) => `Last seen ${timeOrDayAndTime(at, now)}`;

const agentsText = (count: number) => `${count} ${count === 1 ? 'agent' : 'agents'}`;

export const noAgentsText = 'No agents';
/** In place of a count when the phone does not know which agents the computer has. */
export const agentsNotLoadedText = 'Agents not loaded yet';
/** The same once their load has failed, with no saved list to count from. */
export const agentsFailedText = 'Agents could not be loaded';
/** While they are tried again. */
export const loadingAgentsText = 'Loading agents…';
export const workingText = (working: number, total: number) =>
  `${working} working · ${agentsText(total)}`;
export const cannotStartText = (total: number) => `${agentsText(total)} cannot start`;

/** The parts of one computer's screen. */
export const detailText = {
  tools: 'Tools on this computer',
  multica: 'Multica version',
  owner: 'Owner',
  heldBack: 'Its agents cannot start',
  heldBackBody: 'They start again when this computer is back online.',
} as const;

/** When an offline computer was last seen, on its own screen: "Last seen today at 09:12". */
export const lastSeenOnText = (at: number, now: number) => `Last seen ${dayAtTime(at, now)}`;

/** A tool's version, exactly as the tool words it. */
export const versionText = (version: string) => `Version ${version}`;

export const agentsHereText = (count: number) =>
  count === 0 ? 'No agents on this computer' : `${agentsText(count)} on this computer`;

/** An open computer the list no longer has, or may have in a form this app cannot read. */
export const goneText = (name = 'This computer') => `${name} is no longer in this workspace.`;
export const computerUnreadableText =
  'This computer could not be shown. It may have changed on the server.';
export const backToRuntimesLabel = 'Back to runtimes';
