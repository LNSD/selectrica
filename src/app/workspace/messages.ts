import { timeOrDay, timeOrDayAndTime } from '../when';

// Every text of workspace selection, in one place so a later change can revise the wording at once.

/** When a copy that may be out of date was loaded: "Saved 09:10", "Saved yesterday, 18:02" or "Saved 14 Dec, 18:02". */
export const savedText = (loadedAt: number, now: number) =>
  `Saved ${timeOrDayAndTime(loadedAt, now)}`;

/**
 * The same as the state of the team in the full menu, short enough for the room it keeps: "Updated 09:10", "Updated yesterday" or
 * "Updated 14 Dec".
 */
export const tileLoadedText = (loadedAt: number, now: number) =>
  `Updated ${timeOrDay(loadedAt, now)}`;

export const loadingWorkspacesText = 'Loading your workspaces…';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText =
  'Your workspaces have not been loaded yet. They load once you are signed in.';

export const shownNowText = 'Shown now';
export const switchText = 'Switch';
/** What a tap on a workspace of the list does, after its name. */
export const switchToThisText = 'switch to this workspace';
/** A workspace whose agents the app never loaded, told while they may be out of reach. */
export const notLoadedYetText = 'Not loaded yet';
export const closeLabel = 'Close';

/** A workspace in one line: its name, with its slug where another shares the name. */
export const fullName = (name: string, slug: string | undefined) =>
  slug === undefined ? name : `${name}, ${slug}`;

/** What names the workspace in the full menu. */
export const workspaceText = 'Workspace';

/** The full menu's way to another workspace, as a control: the workspace, then what a tap does. */
export const switchName = (name: string) => `Workspace: ${name}. Switch workspace`;

/** The list's refresh failed: the list stays and is marked as possibly out of date. */
export const staleListTitle = 'This list may be out of date.';

/** Every listed workspace is one this version of the app cannot read. */
export const unreadableWorkspaces = {
  title: 'Your workspaces could not be shown',
  body: 'The server listed them in a form this app could not read.',
} as const;

/** Named once, when a complete list no longer has the chosen workspace. */
export const lostText = (name: string) => `“${name}” is no longer available to you.`;

/** An account with no workspace on the server: how to get access, and what the person can do here. */
export const noWorkspace = {
  title: 'No workspace on this server',
  body: (server: string) =>
    `Your account has no workspace on ${server}. Ask a workspace owner to invite you, or create a workspace in the Multica web app, then check again.`,
  checkAgain: 'Check again',
} as const;
