import { type Failure, mayHaveHappened } from '../../client/failure';
import type { ImageProblem } from '../../client/image';
import type { Standing } from '../../services/action';
import type { Kept } from '../../services/agents';
import type { TakingOut } from '../../services/chat-drafts';
import type { ImageUpload } from '../../services/chat-uploads';
import { earlierMayBe, lastRefused } from '../actions/messages';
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

export const pinnedTitle = 'Pinned';
/** The others, once some are pinned. */
export const recentTitle = 'Recent';
/** The fold at the end of the list, which holds the conversations the person put away. */
export const archivedTitle = 'Archived';
/** In place of a list whose every conversation is archived. */
export const allArchived = {
  title: 'No active chats',
  body: 'All your chats are archived.',
} as const;

export const searchLabel = 'Search chats';
/** Said before a search and after one that found nothing, as messages are what a person would expect it to find too. */
export const searchScopeText =
  'Search looks at titles and agent names, not at what was written in a chat.';
const chatsCount = (count: number) => `${count} ${count === 1 ? 'chat' : 'chats'}`;
export const resultsText = (count: number) => `${chatsCount(count)} · titles and agent names`;
export const noneFoundTitle = (typed: string) => `No chats match “${typed}”`;
export const clearSearchLabel = 'Clear search';

export const filterTitle = 'Filter chats';
export const filterShowLabel = 'Show';
export const allChatsLabel = 'All chats';
export const unreadLabel = 'Unread';
export const filterAgentLabel = 'Agent';
export const anyAgentLabel = 'Any agent';
export const clearFiltersLabel = 'Clear filters';
export const removeFilterName = (filter: string) => `Remove filter ${filter}`;
/** What the filter leaves, on the button that shows it. The archived ones are named only when there is nothing else. */
export const showFilteredLabel = (active: number, archived: number) =>
  active === 0 && archived > 0 ? `Show ${archived} archived` : `Show ${chatsCount(active)}`;
/** In the heading of a narrowed list, in place of how many there are. */
export const narrowedText = (left: number, total: number) => `${left} of ${chatsText(total)}`;
/** In place of the rows when a filter leaves none, in the words it was asked in. */
export const noneLeftTitle = (onlyUnread: boolean, agent: string | undefined) =>
  `No ${onlyUnread ? 'unread' : 'active'} chats${agent === undefined ? '' : ` with ${agent}`}`;
export const hiddenText = (count: number) =>
  count === 1
    ? '1 other chat is hidden by the filter.'
    : `${count} other chats are hidden by the filter.`;

/** What can be done to a conversation. The name says which, as two rows can hold the same words. */
export const chatActionLabel = {
  pin: 'Pin',
  unpin: 'Unpin',
  rename: 'Rename',
  archive: 'Archive',
  unarchive: 'Unarchive',
  delete: 'Delete',
} as const;
export const actionName = (label: string, title: string) => `${label} ${title}`;
export const moreName = (title: string) => `More for ${title}`;
/** What a long press on a conversation shows, as a screen reader says it. */
export const holdLabel = 'More';
/** What a conversation in the list waits on, beside the agent's name. */
export const chatStateText = {
  'not-sent': 'Not sent',
  working: 'Working',
  draft: 'Draft',
} as const;
/** While the server has not answered. */
export const actionRunningText = {
  pin: 'Pinning',
  unpin: 'Unpinning',
  archive: 'Archiving',
  unarchive: 'Unarchiving',
  delete: 'Deleting',
} as const;
export const archivedText = 'Chat archived';
export const unarchivedText = 'Chat is back in Chats';
export const deletedText = 'Chat deleted';

export const deleteTitle = 'Delete this chat?';
export const deleteText =
  'Its messages are deleted for good, on the server and on this phone, with anything you have not sent. This cannot be undone.';
export const deleteChatLabel = 'Delete chat';
export const keepChatLabel = 'Keep chat';

/** Before a conversation is archived whose agent works there. */
export const stillWorkingTitle = (agent: string) => `${agent} is still working`;
export const stillWorkingText =
  'The chat was not archived. Wait for the reply, or open the chat to stop it.';
/** The same, from inside the chat. */
export const stillWorkingHereText =
  'The chat was not archived. Wait for the reply, or stop it first.';
export const openChatLabel = 'Open chat';

export const renameTitle = 'Rename chat';
export const titleLabel = 'Title';
export const saveTitleLabel = 'Save';
export const savingTitleText = 'Saving';
export const noTitleText = 'Enter a title.';
export const titleTooLongText = (most: number, now: number) =>
  `A title has at most ${most} characters. This one has ${now}.`;

/** In place of the message field. */
export const isArchivedText = 'This chat is archived. Unarchive it to write.';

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
export const showMoreArchived = (count: number) => `Show ${count} more`;

/** When a conversation was last active: the time today, else the date. */
export const activeText = (at: number, now: number) => timeOrDate(at, now);

/** Who wrote a message and when. */
export const messageLine = (who: string, at: number | undefined, now: number) =>
  at === undefined ? who : `${who} · ${timeOrDayAndTime(at, now)}`;
export const youText = 'You';
/** The person's last message, until something follows it. */
export const deliveredText = 'Delivered';
export const sendingLine = `${youText} · Sending`;
/** A message sent during a reply, until the agent takes it up. */
export const waitingText = 'Waiting its turn';
/** Takes a waiting message out of the conversation and into the field, so that the agent does not get it. */
export const takeBackLabel = 'Take back to edit';
export const removeWaitingLabel = 'Remove';
export const takingOutText = {
  edit: 'Taking the message back',
  remove: 'Removing the message',
} as const;
const takenOut = { edit: 'taken back', remove: 'removed' } as const;
/** While the phone reads the conversation to learn whether a message was taken out. */
export const takeOutUnsureText = (to: TakingOut) =>
  `The message may not have been ${takenOut[to]}. Checking the conversation.`;
/** Why a message still waits after it was asked to be taken out. */
export const keptWaitingText = (
  to: TakingOut,
  { failure, mayYet }: { readonly failure: Failure | undefined; readonly mayYet: boolean },
) => {
  if (failure === undefined || mayYet)
    return `Not ${takenOut[to]} so far. It may still be. Until then it waits.`;
  return failure.kind === 'not-accepted'
    ? `Not ${takenOut[to]}. It still waits.`
    : `Not ${takenOut[to]}. ${failureMessage(failure).what}`;
};
/** Under a message whose turn came before it was taken out. */
export const tooLateText = (agent: string, to: TakingOut) =>
  `${agent} already has this message, so it was not ${takenOut[to]}.`;
/** Under a message sent to go into a reply that did not take it. */
export const lateSteerText = 'This reply could not take it in, so it waits for the next one.';
export const workingText = (agent: string) => `${agent} is working`;

export const messageLabel = 'Message';
/** In the menu over selected words of a reply. */
export const quoteLabel = 'Quote';
export const quoteTitle = (at: number, of: number) => (of === 1 ? 'Quote' : `Quote ${at} of ${of}`);
/** Whose words a quote holds, and when they were written. */
export const quoteFromText = (who: string, at: number | undefined, now: number) =>
  `From ${messageLine(who, at, now)}`;
export const noteLabel = 'Your note';
export const addNoteLabel = 'Add a note';
export const noteDoneLabel = 'Done';
export const showInChatLabel = 'Show in chat';
export const removeQuoteLabel = 'Remove quote';
/** Why Send is off while a quote says nothing of what the person wants. */
export const notesMissingText = (quotes: number) =>
  quotes === 1 ? 'Add a note to the quote.' : 'Add a note to each quote.';
/** Why Send is off. */
export const offlineText = 'Sending needs a connection. Your text is kept on this phone.';
export const signedOutText = 'Sign in again to write. Text you had not sent is kept for you.';
export const offlineStopText = 'Stopping needs a connection.';
export const signedOutStopText = 'Sign in again to stop the reply.';
export const stoppingText = 'Stopping the reply';
export const afterReplyText = 'You can send again after the reply.';
/** What becomes of a message sent now, while the button says Queue. */
export const queueText = 'Waits for this reply to end.';
/** Offered by touch and hold on Steer, for one message. */
export const afterReplyLabel = 'After this reply';
export const stopReplyLabel = 'Stop the reply';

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
/**
 * Why the message is back in the field and what to do before sending it again, or that the person marked it as sent;
 * undefined when nothing went wrong.
 */
export const notSentText = (standing: Standing): string | undefined => {
  if (standing.is === 'settled') return 'Marked as sent.';
  if (standing.is === 'refused') return `Not sent. ${refusalText(standing.failure)}`;
  if (standing.is !== 'unknown') return undefined;
  if (standing.mustCheck)
    return 'Check the conversation first. An earlier message may have been sent, and this goes out as another one.';
  return standing.isLastRefused
    ? `${lastRefused} ${refusalText(standing.failure)} ${earlierMayBe('sent')}`
    : 'This message may not have been sent. Check the conversation. Sent again unchanged, it is not added twice.';
};
export const checkMessagesLabel = 'Check messages';
export const checkingMessagesLabel = 'Checking messages';
export const wasSentLabel = 'It was sent';
export const sendAnywayLabel = 'Send anyway';
/** Takes back that a message was sent, or a chat started. */
export const undoLabel = 'Undo';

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
/** Which chat a notice tells of, when it has no title yet. */
export const withAgentText = (agent: string) => `With ${agent}`;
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
/** Why no conversation was started and what to do before trying again, or that the person marked it as started. */
export const notStartedText = (standing: Standing): string | undefined => {
  if (standing.is === 'settled') return 'Marked as started.';
  if (standing.is === 'refused') return `Not sent. ${refusedStartText(standing.failure)}`;
  if (standing.is !== 'unknown') return undefined;
  if (standing.mustCheck)
    return 'Look in Chats first. The chat may have been started, and this would start another one.';
  return standing.isLastRefused
    ? `${lastRefused} ${refusedStartText(standing.failure)} ${earlierMayBe('started')}`
    : 'The chat may have been started. Check Chats before you send this again.';
};
export const wasStartedLabel = 'It was started';

/** Files the app could read nothing of, not even their names. */
export const filesText = (count: number) =>
  `${count} ${count === 1 ? 'file' : 'files'}, to open in the browser`;
export const unnamedFile = 'File with no name';

export const imageTitle = 'Image';
export const unnamedImage = 'Image with no name';
/** What a tap on an image in a message does. */
export const openImageLabel = (name: string) => `Open image, ${name || unnamedImage}`;
export const loadingImageText = 'Loading image';
export const loadImageAgainLabel = 'Try again';
/** Why an image is not there, in its place. */
export const imageFailedText: { readonly [P in ImageProblem]: string } = {
  unreachable: 'This image is not loaded. It needs a connection.',
  'timed out': 'This image took too long to load.',
  'error status': 'The server could not send this image.',
  'signed out': 'Sign in again to see this image.',
  'not available': 'This image is no longer available to you.',
  'redirect refused':
    'The server keeps this image somewhere else, so it is not loaded here. Open Multica in your browser to see it.',
  'too many redirects': 'The server could not send this image.',
  'too large': 'This image is too large to show here. Open Multica in your browser to see it.',
  'not an image': 'This phone cannot show this image.',
};

export const removeImageLabel = 'Remove image';
export const uploadingImageText = 'Uploading image';
export const cancelUploadLabel = 'Cancel upload';
export const tryImageAgainLabel = 'Try sending again';
/** Why Send is off: the server takes no message without text. */
export const imageNeedsTextText = 'Write a message to send with the image.';
const notAddedText = {
  'too-large': 'This image was not added. It is larger than 100 MB.',
  'wrong-kind': 'This image was not added. It must be a JPEG, PNG, GIF or WebP.',
  unreadable: 'The image was not added. This phone could not open it.',
} as const;
/** What became of the image of a message, and that nothing was sent; undefined when nothing went wrong. */
export const imageProblemText = (upload: ImageUpload): string | undefined => {
  switch (upload.is) {
    case 'idle':
    case 'uploading':
      return undefined;
    case 'cancelled':
      return 'Upload cancelled. Nothing was sent.';
    case 'failed':
      return `The image did not upload, so nothing was sent. ${uploadRefusalText(upload.failure)}`;
    case 'unreadable':
      return 'Nothing was sent. This phone can no longer open the image. Remove it, then add it again.';
    case 'not-added':
      return notAddedText[upload.why];
    case 'left-out':
      return 'The message that came back also had an image. A message takes one, so that image was left out.';
  }
};
const uploadRefusalText = (failure: Failure) =>
  failure.kind === 'not-accepted'
    ? 'The server did not accept it. It may be too large.'
    : refusalText(failure);
/** Under a message the server took without its image. */
export const imageNotSentText = 'The image was not sent with this message.';

export const loadingWholeImageText = 'Loading the full image';
/** Under a smaller copy, which is there itself. */
export const wholeImageFailedText = (problem: ImageProblem) =>
  `This is a smaller copy. ${
    problem === 'unreachable'
      ? 'The full image is not loaded. It needs a connection.'
      : imageFailedText[problem]
  }`;
export const wokenText = (at: number | undefined, now: number) =>
  messageLine('A wakeup set the agent to work', at, now);
/** That a reply failed. */
export const failedTitle = (agent: string) => `${agent} could not finish`;
/** Why, where the server's reason tells a person something. */
export const failedText = (reason: string) => {
  const why = whyFailed(reason);
  return why === undefined ? 'The server did not say why.' : `${why}.`;
};
/** Puts the message the reply was to back in the field. The server can only be asked again by another message. */
export const writeAgainLabel = 'Edit and send again';
export const noReplyTitle = 'No reply';
/** Leads to a reply that came while the person read what is above it. */
export const newReplyLabel = 'New reply';
export const noReplyText = (agent: string) => `${agent} finished without writing an answer.`;
/** Under a message of a kind that came with a later server. */
export const unknownKindText =
  'This is a kind of message this version of the app does not know. Open Multica in your browser to see all of it.';
/** Who wrote a message that is neither the person's nor the agent's. */
export const systemText = 'System';

export const followUpsTitle = 'Suggested next';

/** Time that still runs, as a clock: "0:42", "12:05" or "1:02:05". */
export const runningTime = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  const rest = String(seconds % 60).padStart(2, '0');
  return hours === 0
    ? `${minutes}:${rest}`
    : `${hours}:${String(minutes).padStart(2, '0')}:${rest}`;
};
/** Time that is over, to the second: "38s", "1m 12s" or "1h 2m". */
export const spentTime = (milliseconds: number) => {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  if (hours > 0) return `${hours}h ${minutes}m`;
  return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
};
export const workedLabel = 'Worked';
export const stoppedLabel = (hasTime: boolean) => (hasTime ? 'Stopped after' : 'Stopped');
/** What the line over the steps is called, without its time. */
export const stepsName = (label: string, isOpen: boolean) =>
  `${label}, ${isOpen ? 'hide' : 'show'} steps`;
export const earlierStepsLabel = (count: number) =>
  `${count} earlier ${count === 1 ? 'step' : 'steps'}`;
export const stepsNoteText = {
  done: 'Done',
  private: 'This agent keeps the details of some actions private.',
  loading: 'Loading steps',
  none: 'This reply took no steps.',
} as const;
export const stepsFailedText = 'The steps did not load.';
export const loadStepsLabel = 'Load steps';
/** What a step ran and gave back, by the kind of step. */
export const stepDetail = {
  ran: 'Ran',
  text: 'Text',
  output: 'Output',
  copyRan: 'Copy what it ran',
  copyOutput: 'Copy output',
  copied: 'Copied',
  cut: 'First 8 KB of the output.',
  waiting: 'Nothing has come back yet.',
  nothing: 'Nothing came back.',
} as const;

/** What a link leads to, on the sheet before it opens. */
export const leavingAbout = {
  issue: (workspace: string) => `Issue in ${workspace}`,
  project: (workspace: string) => `Project in ${workspace}`,
  doc: (workspace: string) => `Doc in ${workspace}`,
  pull: 'Pull request on GitHub',
  web: 'Web page',
} as const;
export const leavingText = 'This does not open in the app. It opens in your browser.';
export const openInBrowserLabel = 'Open in browser';
export const copyLinkLabel = 'Copy link';
export const linkCopiedText = 'Link copied';
export const notOpenedText = 'No app on this phone could open the link.';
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
/** What was in the field of a conversation that is gone. */
export const unsentTitle = 'Your unsent message';
export const copyMessageLabel = 'Copy message';
export const messageCopiedText = 'Message copied';
