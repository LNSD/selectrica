import { DateTime, Option } from 'effect';
import type { Capability } from '../../client/capabilities';
import type { Failure } from '../../client/failure';
import type { StopReason } from '../../client/live-end';

// Every text the request states show, in one place so a later change can revise the wording at once (NFR-002).
// Each failure message says what failed and the next step; one with no next step says that none applies (FR-014).
// No message carries a status code or the server's wording (FR-013).

/** A failure told in the user's terms: what failed, and what to do next. */
export interface FailureMessage {
  readonly what: string;
  readonly next: string;
}

const noStep = 'Nothing you can do in the app will fix this.';

/** A saved address that is refused now: only one with leading zeros is, as each was checked when it was entered. */
const addressNotAllowed: FailureMessage = {
  what: 'The app no longer sends anything to this server address. Nothing was sent.',
  next: 'If you are signed in, sign out first. Then connect to the server again and enter its address without leading zeros, such as 10.0.0.1.',
};

/** The time of day the user may try again, in the phone's locale. */
export const timeOfDay = (at: DateTime.Utc) =>
  new Date(DateTime.toEpochMillis(at)).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

/** One message per failure kind of FR-012, with its next step of FR-056. */
export const failureMessage = (failure: Failure): FailureMessage => {
  switch (failure.kind) {
    case 'unreachable':
      return {
        what: 'The server cannot be reached.',
        next: 'Check your connection, then try again.',
      };
    case 'took-too-long':
      return { what: 'The server took too long to answer.', next: 'Try again.' };
    case 'signed-out':
      return { what: 'You are signed out.', next: 'Sign in again to continue.' };
    case 'not-allowed':
      switch (failure.reason) {
        case 'account-deleted':
          return { what: 'Your account has been deleted.', next: noStep };
        case 'not-allowed-on-server':
          return { what: 'Your account is not allowed on this server.', next: noStep };
        case 'role':
          return { what: 'You are not allowed to do this.', next: noStep };
      }
      break;
    case 'feature-turned-off':
      return { what: 'This feature is turned off on this server.', next: noStep };
    case 'address-not-allowed':
      return addressNotAllowed;
    case 'not-found':
      return { what: 'This was not found, or is not available to you.', next: noStep };
    case 'not-accepted':
      return {
        what: 'The request was not accepted.',
        next: failure.nextStep === 'try-again' ? 'Change it, then try again.' : noStep,
      };
    case 'server-problem':
      return { what: 'The server had a problem.', next: 'Try again.' };
    case 'unreadable':
      return { what: "The server's reply could not be read.", next: 'Try again.' };
    case 'sign-in-unreadable':
      return {
        what: 'Your sign-in could not be read on this phone. Nothing was sent.',
        next: 'You are still signed in. Try again.',
      };
    case 'too-many-requests':
      return {
        what: 'The server refused: too many requests.',
        next: Option.match(failure.retryAt, {
          onNone: () => 'Wait a moment, then try again.',
          onSome: (at) => `Wait. You can try again at ${timeOfDay(at)}.`,
        }),
      };
  }
};

/** Shown again when a refresh or try again is asked for before a stated wait has passed (FR-083). */
export const notSentYet = (at: DateTime.Utc) => `Not sent. You can try again at ${timeOfDay(at)}.`;

export const loadingText = 'Loading…';
export const refreshingText = 'Refreshing…';
export const emptyText = 'There is nothing here.';
export const tryAgainLabel = 'Try again';
export const signInAgainLabel = 'Sign in again';

/** What each capability of `GET /api/config` lets the user do, as the "too old" refusal names it (FR-028). */
export const capabilityLabels: { readonly [C in Capability]: string } = {
  local_worktree_supported: 'Local worktrees',
  agent_conversation_starters_supported: 'Agent conversation starters',
  webhook_payload_conditions_supported: 'Webhook payload conditions',
  issue_create_properties_supported: 'Issue properties on create',
  issue_blockers_supported: 'Issue blockers',
  comment_delete_keep_replies_supported: 'Deleting a comment but keeping its replies',
  issue_batch_ops_supported: 'Changing several issues at once',
};

export const supportedText = 'Available';
export const tooOldText = 'This server is too old for this feature.';

/** A list item the app could not read, in its place in the list (FR-035). */
export const unreadableItemText = 'This item could not be shown.';

/** The live-connection indication of adr-004 decision 26: each state in text, and a stop with its reason. */
export const liveStateText = {
  connecting: 'Live updates: connecting…',
  running: 'Live updates: on',
  paused: 'Live updates: paused. Reconnecting…',
} as const;

export const liveStopText: { readonly [R in StopReason]: FailureMessage } = {
  'signed-out': {
    what: 'Live updates stopped: you are signed out.',
    next: 'Sign in again to continue.',
  },
  'address-not-allowed': addressNotAllowed,
  'not-available-in-workspace': {
    what: 'Live updates are not available to you in this workspace.',
    next: noStep,
  },
  'account-disabled': { what: 'Live updates stopped: your account is disabled.', next: noStep },
  'account-deleted': { what: 'Live updates stopped: your account has been deleted.', next: noStep },
  'not-allowed-on-server': {
    what: 'Live updates stopped: your account is not allowed on this server.',
    next: noStep,
  },
};

export const reconnectNowLabel = 'Reconnect now';

/** The end of a long list while its next part loads (FR-038). */
export const loadingMoreText = 'Loading more…';

/** The end of a long list with nothing more to load (FR-040). */
export const listEndText = 'That is everything.';
