// Every text of workspace selection, in one place so a later change can revise the wording at once.

const time = (at: Date) => at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** When something loaded, after its label: "09:10", "yesterday, 18:02" or "14 Dec, 18:02". */
export const loadedWhen = (loadedAt: number, now: number) => {
  const at = new Date(loadedAt);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (sameDay(at, today)) return time(at);
  if (sameDay(at, yesterday)) return `yesterday, ${time(at)}`;
  const day = at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${day}, ${time(at)}`;
};

/** When the shown list loaded: "Updated 09:10", "Updated yesterday, 18:02" or "Updated 14 Dec, 18:02". */
export const loadedText = (loadedAt: number, now: number) => `Updated ${loadedWhen(loadedAt, now)}`;

export const loadingWorkspacesText = 'Loading your workspaces…';

/** No copy, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText =
  'Your workspaces have not been loaded yet. They load once you are signed in.';

export const refreshWorkspacesName = 'Refresh workspaces';
export const shownNowText = 'Shown now';
export const switchText = 'Switch';
/** The picker's button once another workspace is selected: it names what a tap does. */
export const switchToText = (name: string) => `Switch to ${name}`;
export const swipeTip =
  'Tip: swipe the workspace name left or right to move through this list without opening it.';
/** A workspace whose agents the app never loaded, told while they may be out of reach. */
export const notLoadedYetText = 'Not loaded yet';
export const accountLabel = 'Account';
export const closeLabel = 'Close';

/** A workspace in one line: its name, with its slug where another shares the name. */
export const fullName = (name: string, slug: string | undefined) =>
  slug === undefined ? name : `${name}, ${slug}`;

/** The workspace bar's name as a control: the workspace, then what a tap does. */
export const barName = (name: string) => `Workspace: ${name}. Switch workspace`;

/** The list's refresh could not reach the server, which the app cannot tell from the phone being offline. */
export const offlineList = {
  title: 'You’re offline, or the server can’t be reached.',
  body: (loadedAt: number, now: number) => `This list is from ${loadedWhen(loadedAt, now)}.`,
} as const;

/** The list's refresh failed some other way: the list stays and is marked as possibly out of date. */
export const staleListTitle = 'This list may be out of date.';

/** Every listed workspace is one this version of the app cannot read. */
export const unreadableWorkspaces = {
  title: 'Your workspaces could not be shown',
  body: 'The server listed them in a form this app could not read. Refresh to try again.',
} as const;

/** Named once, when a complete list no longer has the chosen workspace. */
export const lostText = (name: string) => `“${name}” is no longer available to you.`;

/** An account with no workspace on the server: how to get access, and what the person can do here. */
export const noWorkspace = {
  title: 'No workspace on this server',
  body: (server: string) =>
    `Your account has no workspace on ${server}. Ask a workspace owner to invite you, or create a workspace in the Multica web app, then check again.`,
  checkAgain: 'Check again',
  changeServer: 'Change server',
} as const;
