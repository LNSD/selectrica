import { whyFailed } from '../agents/run-messages';
import { timeOrDate, timeOrDayAndTime } from '../when';

// Every text of the conversations, in one place so a later change can revise the wording at once.

export const chatsTitle = 'Chats';

/** A conversation whose title is empty, or not known yet. */
export const untitled = 'Conversation';
/** An agent the phone has no name for. */
export const unnamedAgent = 'Agent';

export const loadingChatsText = 'Loading conversations';
/** No list, nothing loading and no failure: the sign-in cannot send requests yet. */
export const notLoadedText =
  'Conversations have not been loaded yet. They load once you are signed in.';

export const noChats = {
  title: 'No conversations yet',
  body: 'A conversation you start with an agent in the browser shows here.',
} as const;

/** Someone whom the server tells nothing of the conversations in a workspace. */
export const notAvailable = {
  title: 'Conversations are not available',
  body: 'They are not available to this account in this workspace.',
  tile: 'Not available to this account',
} as const;

export const unreadText = (count: number) => `${count} unread`;
export const chatsText = (count: number) =>
  `${count} ${count === 1 ? 'conversation' : 'conversations'}`;
export const showMoreChats = 'Show older conversations';

/** When a conversation was last active: the time today, else the date. */
export const activeText = (at: number, now: number) => timeOrDate(at, now);

/** Who wrote a message and when. */
export const messageLine = (who: string, at: number | undefined, now: number) =>
  at === undefined ? who : `${who} · ${timeOrDayAndTime(at, now)}`;
export const youText = 'You';

export const filesText = (count: number) =>
  `${count} ${count === 1 ? 'file' : 'files'}, to open in the browser`;
export const wokenText = (at: number | undefined, now: number) =>
  messageLine('A wakeup set the agent to work', at, now);
/** That a reply failed, and why where the server's reason tells a person something. */
export const failedText = (reason: string) => {
  const why = whyFailed(reason);
  return `The agent could not finish this reply.${why === undefined ? '' : ` ${why}.`}`;
};
export const noTextText = 'This message has no text to show.';
export const unreadableText = 'Some messages could not be shown.';

export const noMessages = 'Nothing has been written here yet.';
export const startText = 'Start of the conversation';
export const showEarlierLabel = 'Show earlier messages';

/** What stands in place of the messages. */
export const messagesTexts = {
  loading: 'Loading messages',
  notLoaded: 'The messages did not load',
  notYet: 'The messages load once you are signed in.',
  notOnPhone: 'These messages were not loaded before, so they cannot be shown now.',
} as const;

/** Over messages that stay, when newer ones could not be loaded. */
export const newerTexts = {
  loading: 'Loading newer messages',
  notLoaded: 'Newer messages did not load',
  notYet: 'Newer messages load once you are signed in.',
  notOnPhone: 'Newer messages load once the connection is back.',
} as const;

/** Before the messages shown. */
export const earlierTexts = {
  loading: 'Loading earlier messages',
  notLoaded: 'Earlier messages did not load',
  notYet: 'Earlier messages load once you are signed in.',
  notOnPhone: 'Earlier messages load once the connection is back.',
} as const;

export const chatGoneText = 'This conversation is no longer available to you.';
export const backToChatsLabel = 'Back to Chats';
