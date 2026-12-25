import { DateTime, Option, Result } from 'effect';
import { parseUrl } from '../../client/api-root';
import type { CheckStep } from '../../design/status';
import type { CardState, StatusCardProps } from '../../design/status-card';
import type { FinishedCheck, Status } from '../../services/connection-status';
import type { SessionView } from '../../services/session';
import { failureMessage } from '../request-state/messages';
import { checksOf } from '../setup/checks';
import { failedFact, problemText, stepNames } from '../setup/messages';
import { unreadableNotice } from '../sign-in/messages';
import { dayAtTime } from '../when';
import {
  type CauseText,
  checkAgainLabel,
  checkNowLabel,
  checkProblemText,
  endText,
  noNetworkText,
  notReachedText,
  signInEndedText,
  signInStep,
} from './messages';

// What the Connection screen shows, worked out from the app's one connection status and the session alone.

/** A session with an account to show. */
type Session = Extract<SessionView, { status: 'signed-in' | 'signed-out' }>;

/** How the sign-in stands, without whose it is. */
export type SignInState =
  | { readonly status: 'signed-in'; readonly unreadable: boolean }
  | { readonly status: 'signed-out' };

export interface Known {
  readonly status: Status;
  readonly session: Session;
  /** The account's name. */
  readonly name: string;
  readonly now: number;
}

const millis = Option.map(DateTime.toEpochMillis);
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const isHttps = (url: string) => url.startsWith('https:');

/** Why the server is told as unreachable or having a problem: what a check found, or how a request ended. */
const serverCause = ({ status, session }: Known): CauseText | undefined => {
  const cause = Option.getOrUndefined(status.cause);
  if (cause === undefined) return undefined;
  const check = Option.getOrUndefined(cause.check);
  if (check?._tag === 'Failed') return checkProblemText(check.problem, session.url);
  const { what, next } = check === undefined ? endText(cause.end) : failureMessage(check.failure);
  return { title: what, body: next };
};

type Card = Pick<StatusCardProps, 'state' | 'host' | 'who' | 'reached' | 'cause'> & {
  /** What the card's button does, if it has one. */
  readonly action?: { readonly does: 'check' | 'sign-in-again'; readonly label: string };
  /** Whether it offers to sign out too: on a problem, which may be a server that is gone for good. */
  readonly offersSignOut: boolean;
};

const hostOf = (url: string) => {
  const parsed = parseUrl(url);
  return Result.isSuccess(parsed) ? parsed.success.root.host : url;
};

/** The state the connection is in, a running check left out. */
const settledState = ({ verdict }: Pick<Status, 'verdict'>, session: SignInState): CardState => {
  switch (verdict) {
    case 'not-checked':
    case 'reached':
    case 'connected':
      if (session.status === 'signed-in' && session.unreadable) return 'sign-in-not-checked';
      return verdict === 'not-checked' ? verdict : 'connected';
    default:
      return verdict;
  }
};

/** The one state to tell of the connection. A running check hides a problem, but not that all is well or signed out. */
export const stateOf = (
  status: Pick<Status, 'verdict' | 'checking'>,
  session: SignInState,
): CardState => {
  const settled = settledState(status, session);
  return Option.isNone(status.checking) || settled === 'connected' || settled === 'signed-out'
    ? settled
    : 'checking';
};

/** The status card: one state, why, and the one next step. */
export const cardOf = (known: Known): Card => {
  const { status, session, name, now } = known;
  const state = stateOf(status, session);
  const settled = settledState(status, session);
  const card = {
    state,
    // A check that runs again keeps it, so nothing moves under the finger.
    offersSignOut: settled !== 'connected' && settled !== 'not-checked',
    host: hostOf(session.url),
    who: session.status === 'signed-in' ? `as ${name}` : undefined,
    reached: Option.match(millis(status.lastReached), {
      onNone: () => notReachedText,
      onSome: (at) => `Last reached ${dayAtTime(at, now)}`,
    }),
  };
  const label = settled === 'not-checked' ? checkNowLabel : checkAgainLabel;
  const action = { does: 'check', label } as const;
  switch (state) {
    case 'connected':
      return card;
    case 'signed-out':
      return {
        ...card,
        cause: signInEndedText,
        action: { does: 'sign-in-again', label: 'Sign in again' },
      };
    case 'checking':
    case 'not-checked':
      return { ...card, action };
    case 'phone-offline':
      return { ...card, cause: noNetworkText, action };
    case 'server-unreachable':
    case 'server-problem':
      return { ...card, cause: serverCause(known), action };
    case 'sign-in-not-checked':
      return {
        ...card,
        cause: { title: unreadableNotice.what, body: unreadableNotice.next },
        action,
      };
  }
};

const step = (state: CheckStep['state'], fact?: string): CheckStep => ({
  name: signInStep.name,
  state,
  fact,
});

/** The sign-in after a check that ended. */
const signInAfter = ({ session, name }: Known, { end }: FinishedCheck): CheckStep => {
  if (end._tag === 'Failed') return step('not-run', signInStep.stillSignedIn);
  if (end._tag === 'Passed') return step('accepted', name);
  const { kind } = end.failure;
  // Refused then, and signed in again since.
  if (kind === 'signed-out' && session.status === 'signed-in') return step('not-run');
  if (kind === 'sign-in-unreadable') return step('not-run', signInStep.unreadable);
  return step('failed', `${failureMessage(end.failure).what} ${signInStep.stillSignedIn}`);
};

const notRun: ReadonlyArray<CheckStep> = Object.values(stepNames).map((name) => ({
  name,
  state: 'not-run',
}));

/** The server's three steps: of the running check, of the last one that ended, or that none ran. They name nobody. */
export const serverStepsOf = (
  status: Pick<Status, 'checking' | 'verdict' | 'lastCheck'>,
): ReadonlyArray<CheckStep> => {
  if (Option.isSome(status.checking)) return checksOf(status.checking.value);
  if (status.verdict === 'phone-offline')
    return [
      { name: stepNames.reach, state: 'failed', fact: noNetworkText.title },
      ...notRun.slice(1),
    ];
  if (Option.isNone(status.lastCheck)) return notRun;
  const { end } = status.lastCheck.value;
  if (end._tag !== 'Failed') return checksOf({ _tag: 'Passed', checked: end.checked });
  // The card may tell of something newer, so the failed step says itself what it saw.
  const fact = failedFact(end.problem) ?? problemText(end.problem).title;
  return checksOf(end).map((shown) => (shown.state === 'failed' ? { ...shown, fact } : shown));
};

/** The step after the server's: whether the sign-in was accepted. */
const signInStepOf = (known: Known): CheckStep => {
  const { status, session } = known;
  if (Option.isSome(status.checking))
    return step(status.checking.value._tag === 'Passed' ? 'running' : 'waiting');
  // The server says so of the sign-in, whichever request it refused.
  if (session.status === 'signed-out') return step('ended', signInStep.refused);
  if (status.verdict === 'phone-offline') return step('not-run', signInStep.stillSignedIn);
  return Option.match(status.lastCheck, {
    onNone: () => step('not-run'),
    onSome: (check) => signInAfter(known, check),
  });
};

/** The four steps of a check. */
export const stepsOf = (known: Known): ReadonlyArray<CheckStep> => [
  ...serverStepsOf(known.status),
  signInStepOf(known),
];

/** How much newer than the check the last word may be before the steps say when they ran, though both agree. */
const agreeing = 60_000;

/** When the shown steps ran, if the card's verdict is newer. */
export const ranAt = ({ status, now }: Known): string | undefined => {
  if (Option.isSome(status.checking) || Option.isNone(status.lastCheck)) return undefined;
  // The steps then say what the phone says now.
  if (status.verdict === 'phone-offline') return undefined;
  const check = status.lastCheck.value;
  const at = DateTime.toEpochMillis(check.at);
  const newest = Math.max(
    Option.getOrElse(millis(status.lastReached), () => 0),
    Option.getOrElse(millis(Option.map(status.lastFailure, (failure) => failure.at)), () => 0),
  );
  const well = status.verdict === 'reached' || status.verdict === 'connected';
  const newer = newest > at && (well !== (check.end._tag === 'Passed') || newest - at >= agreeing);
  return newer ? `Ran ${dayAtTime(at, now)}` : undefined;
};

export interface Fact {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}

export const securityOf = (url: string): Fact & { readonly encrypted: boolean } => ({
  label: 'Security',
  encrypted: isHttps(url),
  value: isHttps(url) ? 'Encrypted' : 'Not encrypted',
  detail: isHttps(url) ? 'HTTPS' : 'Plain HTTP',
});

/** The version as the last passed check read it. */
export const versionOf = ({ status, now }: Known): Fact => {
  const label = 'Server version';
  if (Option.isNone(status.reported)) return { label, value: 'Not known yet' };
  const { at, version } = status.reported.value;
  return Option.match(version, {
    onNone: () => ({ label, value: 'Not reported' }),
    onSome: (value) => ({
      label,
      value,
      detail: `Reported ${dayAtTime(DateTime.toEpochMillis(at), now)}`,
    }),
  });
};

export const lastFailureOf = ({ status, now }: Known): Fact => {
  const label = 'Last failure';
  const failure = Option.getOrUndefined(status.lastFailure);
  if (failure === undefined) return { label, value: 'None', detail: 'Since the app opened' };
  return {
    label,
    value: capital(dayAtTime(DateTime.toEpochMillis(failure.at), now)),
    detail: endText(failure.end).what,
  };
};
