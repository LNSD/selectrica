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

/** A refresh failed over a dated copy, an empty one included: the copy stays and is marked as possibly out of date. */
export const staleTitle = 'Your workspace list may be out of date.';

export const refreshWorkspacesName = 'Refresh workspaces';
export const chooseHeading = 'Choose a workspace';
export const shownNowText = 'Shown now';
export const switchText = 'Switch';
export const accountLabel = 'Account';
export const closeLabel = 'Close';

/** The workspace bar's spoken name: the workspace, its slug where its name is shared, then what a tap does. */
export const barName = (name: string, slug: string | undefined) =>
  `Workspace: ${slug === undefined ? name : `${name}, ${slug}`}. Switch workspace`;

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
