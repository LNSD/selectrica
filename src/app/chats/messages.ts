import { type Failure, mayHaveHappened } from '../../client/failure';
import type { Kept } from '../../services/agents';
import type { NotSent } from '../../services/chat-drafts';
import { whyFailed } from '../agents/run-messages';
import { cannotRun } from '../agents/word';
import { failureMessage, timeOfDay } from '../request-state/messages';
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
  body: 'A conversation you start with an agent shows here.',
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
/** The person's last message, until something follows it. */
export const deliveredText = 'Delivered';
export const sendingLine = `${youText} · Sending`;
export const workingText = (agent: string) => `${agent} is working`;

export const messageLabel = 'Message';
/** Why Send is off. */
export const offlineText = 'Sending needs a connection.';
export const signedOutText = 'Sign in again to send.';
export const offlineStopText = 'Stopping needs a connection.';
export const signedOutStopText = 'Sign in again to stop the reply.';
export const stoppingText = 'Stopping the reply';
export const afterReplyText = 'You can send again after the reply.';

const refusalText = (failure: Failure) => {
  switch (failure.kind) {
    case 'not-allowed':
      return failure.reason === 'role'
        ? 'You are not allowed to give this agent work.'
        : failureMessage(failure).what;
    case 'not-accepted':
      return 'The server did not accept it. The conversation or its agent may be archived, or the agent has no computer to run on.';
    case 'not-found':
      return chatGoneText;
    case 'too-many-requests':
      return failure.retryAt._tag === 'Some'
        ? `Too many requests. You can send it at ${timeOfDay(failure.retryAt.value)}.`
        : 'Too many requests. Wait a moment, then send it again.';
    default:
      return failureMessage(failure).what;
  }
};
/** Why the message is back in the field, and what to do before sending it again. */
export const notSentText = ({ failure, mayBeSent }: NotSent) =>
  mayBeSent
    ? 'This message may not have been sent. Check the conversation before you send it again.'
    : `Not sent. ${refusalText(failure)}`;

/** Why the agent goes on, or may, after a stop. */
export const notStoppedText = (failure: Failure) => {
  if (mayHaveHappened(failure))
    return 'The reply may not have been stopped. If the agent is still working, stop it again.';
  switch (failure.kind) {
    case 'too-many-requests':
      return failure.retryAt._tag === 'Some'
        ? `Not stopped. Too many requests. You can stop it at ${timeOfDay(failure.retryAt.value)}.`
        : 'Not stopped. Too many requests. Wait a moment, then stop it again.';
    case 'not-allowed':
      return failure.reason === 'role'
        ? 'Not stopped. You are not allowed to stop this agent.'
        : `Not stopped. ${failureMessage(failure).what}`;
    default:
      return `Not stopped. ${failureMessage(failure).what}`;
  }
};
/** In place of a message whose reply was stopped before it began. */
export const returnedText = (agent: string) =>
  `Stopped before ${agent} wrote anything. Your message is back in the field.`;
/** Under what the agent had written. */
export const stoppedText = 'This reply was stopped.';
export const stoppedUnknownText =
  'This reply was stopped. What the agent had written did not load.';

export const newChatTitle = 'New chat';
export const chatWithLabel = 'Chat with';
export const messageToLabel = (agent: string) => `Message ${agent}`;
export const startingText = 'Starting the chat';
export const openChatsLabel = 'Open Chats';
export const chooseAgentText = 'Choose who to chat with. Earlier chats are under Chats.';
/** Whether the agent can answer, as far as the phone knows. */
export const agentStandingText = (agent: Kept) => {
  const { name, availability } = agent;
  if (cannotRun(agent)) return `${name} has no computer to run on, so it cannot take a message.`;
  if (availability === 'offline' || availability === 'unstable')
    return `${name} is offline. It answers once its computer is back.`;
  const earlier = 'Earlier chats are under Chats.';
  return availability === 'online' ? `${name} is online. ${earlier}` : earlier;
};
/** As `refusalText`, where the agent is what the person can change. */
const refusedStartText = (failure: Failure) => {
  switch (failure.kind) {
    case 'not-allowed':
      return failure.reason === 'role'
        ? `${refusalText(failure)} Choose another agent.`
        : refusalText(failure);
    case 'not-accepted':
      return 'The agent may be archived or have no computer to run on. Choose another agent.';
    case 'not-found':
      return 'This agent is no longer available to you. Choose another agent.';
    default:
      return refusalText(failure);
  }
};
/** Why no conversation was started, and what to do before trying again. */
export const notStartedText = ({ failure, mayBeSent }: NotSent) =>
  mayBeSent
    ? 'The chat may have been started. Check Chats before you send this again.'
    : `Not sent. ${refusedStartText(failure)}`;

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
