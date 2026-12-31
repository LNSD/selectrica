import type { Failure } from '../../client/failure';
import type { Standing } from '../../services/action';
import type { ActionFailure, Past, Unknown } from '../../services/action-notices';
import { type FailureMessage, failureMessage } from '../request-state/messages';

// What the app says of a change that did not end well, in one place so a later change can revise the wording at once. It
// never says that a change was refused when it may have been made (adr-004 decision 9).

const keptText = 'What you entered is still here.';

/** Why nobody knows whether the last try was saved, where that tells the person something. */
const whyUnknown = (failure: Failure): string => {
  switch (failure.kind) {
    // Of a change with a key: the server is still working on it, or refused a repeat that the app itself sent.
    case 'not-accepted':
      return 'The server has not said what became of it.';
    // The words of a read, "could not be read", would tell of something the person did not ask for.
    case 'unreadable':
      return 'The server did not give a clear answer.';
    default:
      return failureMessage(failure).what;
  }
};

export const lastRefused = 'The last try was refused.';
export const earlierMayBe = (past: Past) => `An earlier one may have been ${past}.`;

/** What is known of a change that may have been saved, and what to do where the last try was refused. */
const unknownText = ({ failure, isLastRefused }: Unknown): string => {
  if (!isLastRefused) return whyUnknown(failure);
  const { what, next } = failureMessage(failure);
  return `${lastRefused} ${what} ${next} ${earlierMayBe('saved')}`;
};

/** Before a change goes out again that the server cannot tell from the first. */
export const checkFirst: FailureMessage = {
  what: 'Check before you send this again',
  next: 'It may have been saved already, and sending it again could save it twice.',
};

/** An action that failed, on the screen that holds what was entered. */
export const failedText = (
  standing: Extract<Standing, { is: 'refused' | 'unknown' }>,
): FailureMessage => {
  if (standing.is === 'refused') {
    const { what, next } = failureMessage(standing.failure);
    return { what: 'Not saved', next: `${what} ${next} ${keptText}` };
  }
  return standing.mustCheck
    ? checkFirst
    : { what: 'This may not have been saved', next: `${unknownText(standing)} ${keptText}` };
};

export const sendAgainLabel = 'Send again';
export const wasSavedLabel = 'It was saved';

/** The same failure on another screen, named by what the person was doing. */
export const noticeText = (name: string, past: Past, ended: ActionFailure) =>
  ended.is === 'unknown'
    ? {
        title: `${name}: may not have been ${past}`,
        body: ended.isLastRefused
          ? `${lastRefused} ${earlierMayBe(past)}`
          : whyUnknown(ended.failure),
      }
    : { title: `${name}: not ${past}`, body: failureMessage(ended.failure).what };
export const goBackLabel = 'Open what you entered';
