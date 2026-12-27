import { Cause, DateTime, Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { type ReactNode, useState } from 'react';

import { StyleSheet, View } from 'react-native';
import { type ClientFailure, type Failure, failureOf } from '../../client/failure';
import { canTryAgain, heldAt } from '../../client/retry';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { NothingSaved } from '../connection/nothing-saved';
import { leftToTell, useToldProblem } from '../connection/view';
import { useRetryOnSignIn } from '../session';

import {
  emptyText,
  type FailureMessage,
  failureMessage,
  loadingText,
  notSentYet,
  refreshingText,
  signInAgainLabel,
  tryAgainLabel,
} from './messages';

// The shared request states of adr-004 decision 26: loading, empty, failure with its next step, and refreshing,
// rendered from the client's values, drawn with the design system's content states (adr-016 decision 14).

/** The failure a read ended with, unless it is running again or was only interrupted. */
const shownFailure = (result: AsyncResult.AsyncResult<unknown, ClientFailure>) =>
  result._tag === 'Failure' && !result.waiting && !Cause.hasInterruptsOnly(result.cause)
    ? failureOf(result.cause)
    : undefined;

/** Whether a refresh runs over content the screen already shows (FR-079). */
export const isRefreshing = (result: AsyncResult.AsyncResult<unknown, ClientFailure>) =>
  result.waiting && Option.isSome(AsyncResult.value(result));

/** The one way a screen asks for a read again: its refresh action and every try again go through it. */
export interface RefreshGate {
  /** Sends the refresh, unless a stated wait is running; then it sends nothing and shows the time again. */
  readonly refreshUnlessWaiting: () => void;
  /** The time shown again after a refresh held back by a stated wait. */
  readonly heldUntil: Option.Option<DateTime.Utc>;
}

/** Gates a read's refresh by the stated wait of its last failure; it never sends one by itself (FR-069, FR-083). */
export const useRefreshGate = (
  result: AsyncResult.AsyncResult<unknown, ClientFailure>,
  refresh: () => void,
): RefreshGate => {
  const [heldUntil, setHeldUntil] = useState<Option.Option<DateTime.Utc>>(Option.none());
  return {
    heldUntil,
    refreshUnlessWaiting: () => {
      // Read on each tap: nothing renders when the wait ends. `retryAt` comes from Effect's default clock, which
      // reads `Date.now` too.
      const wait = heldAt(shownFailure(result), DateTime.makeUnsafe(Date.now()));
      setHeldUntil(wait);
      if (Option.isNone(wait)) refresh();
    },
  };
};

/** Says that the last tap sent nothing, and the server's stated time; nothing when no tap was held. */
export const HeldNotice = ({ until }: { readonly until: Option.Option<DateTime.Utc> }) =>
  Option.match(until, {
    onNone: () => null,
    onSome: (at) => (
      <View role="alert">
        <Message kind="warning" body={notSentYet(at)} />
      </View>
    ),
  });

/**
 * The time to show after a try again that a service held back, from that try again's `result`. None while it runs, and
 * none once `failure` is no longer the refusal that stated the time, such as after a later load succeeded.
 */
export const heldTap = (
  result: AsyncResult.AsyncResult<Option.Option<DateTime.Utc>, unknown>,
  failure: Option.Option<Failure>,
): Option.Option<DateTime.Utc> =>
  AsyncResult.isSuccess(result) && !result.waiting
    ? Option.filter(result.value, (until) =>
        Option.exists(
          failure,
          (shown) =>
            shown.kind === 'too-many-requests' &&
            Option.exists(shown.retryAt, (at) => DateTime.Equivalence(at, until)),
        ),
      )
    : Option.none();

/** A next step's control: a full-width secondary button, busy while `busyText` says what it is doing. */
export const Action = ({
  label,
  onPress,
  busyText,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly busyText?: string | undefined;
}) => (
  <Button
    kind="secondary"
    label={label}
    onPress={onPress}
    busy={busyText !== undefined}
    taskText={busyText}
  />
);

/**
 * A screen's own control to load its content again, for a screen that has no failure to show it with. While a problem of
 * the connection is told over the screen it shows nothing, as what tells it alone tries again.
 */
export const ScreenRetry = ({
  kind = 'secondary',
  label = tryAgainLabel,
  onPress,
  busy,
  taskText,
}: {
  readonly kind?: 'primary' | 'secondary';
  readonly label?: string;
  readonly onPress: () => void;
  readonly busy: boolean;
  readonly taskText?: string;
}) =>
  useToldProblem() === undefined ? (
    <Button kind={kind} label={label} onPress={onPress} busy={busy} taskText={taskText} />
  ) : null;

/**
 * A failure, what failed and its next step, with the control for that step where one applies (FR-014). Given
 * `staleTitle`, it is a failed refresh over content still shown: a warning under that title, the failure its body.
 * Given `words`, they take the place of the shared ones for a failure that can be tried again.
 * Without `onTryAgain`, the screen has its own way to try again and no control is drawn for it.
 * Given `retryingText`, the request runs again and its try again is busy with those words. While a problem of the
 * connection is told over the screen, a failure of it is neither told again nor tried again here. Any other failure keeps
 * its message and its next step.
 */
export const FailureNotice = ({
  failure,
  onTryAgain,
  onSignInAgain,
  staleTitle,
  words,
  retryingText,
}: {
  readonly failure: Failure;
  readonly onTryAgain?: () => void;
  readonly onSignInAgain: () => void;
  readonly staleTitle?: string;
  readonly words?: ((failure: Failure) => FailureMessage) | undefined;
  readonly retryingText?: string | undefined;
}) => {
  const problem = useToldProblem();
  if (Option.isNone(leftToTell(Option.some(failure), problem))) return null;
  const { what, next } = (canTryAgain(failure) && words ? words : failureMessage)(failure);
  return (
    <Message
      kind={staleTitle === undefined ? 'error' : 'warning'}
      title={staleTitle ?? what}
      body={staleTitle === undefined ? next : `${what} ${next}`}
      actions={
        canTryAgain(failure) ? (
          onTryAgain && (
            <Action label={tryAgainLabel} onPress={onTryAgain} busyText={retryingText} />
          )
        ) : failure.nextStep === 'sign-in-again' ? (
          <Action label={signInAgainLabel} onPress={onSignInAgain} />
        ) : undefined
      }
    />
  );
};

/**
 * What stands in place of content that never loaded: loading, how the last load failed, or that none ran yet. A load
 * tried again keeps the notice, with its try again busy, so nothing moves under a second tap. A notice without that
 * button has nothing to show the load with, so loading replaces it. While a problem of the connection is told
 * over the screen, this says only that nothing is saved for it, whatever loads.
 */
export const NotLoaded = ({
  failure,
  loading,
  loadingText,
  notLoadedText,
  failedWords,
  waiting = 'area',
  onTryAgain,
  onSignInAgain,
}: {
  readonly failure: Option.Option<Failure>;
  readonly loading: boolean;
  readonly loadingText: string;
  /** Nothing loads and nothing failed: the sign-in cannot send requests yet. */
  readonly notLoadedText: string;
  /** What the screen says of a failure that can be tried again, in place of the shared words. */
  readonly failedWords?: (failure: Failure) => FailureMessage;
  /** How the wait is drawn: over the area of a screen, or as a line above something else. */
  readonly waiting?: 'area' | 'line';
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const problem = useToldProblem();
  if (problem !== undefined && Option.isNone(leftToTell(failure, problem)))
    return <NothingSaved problem={problem} />;
  if (loading && !Option.exists(failure, canTryAgain))
    return <Waiting mode={waiting} text={loadingText} />;
  if (Option.isNone(failure)) return <Text color="textSecondary">{notLoadedText}</Text>;
  return (
    <FailureNotice
      failure={failure.value}
      onTryAgain={onTryAgain}
      onSignInAgain={onSignInAgain}
      words={failedWords}
      retryingText={loading ? loadingText : undefined}
    />
  );
};

/**
 * Shows a read's `AsyncResult`: loading, then its content or empty state, a failure in place of loading, a
 * failure beside content, and refreshing over content (FR-004 to FR-006, FR-062, FR-079, FR-080).
 *
 * The screen owns its scroll container and the platform's refresh action, and wires that action to the same
 * `gate` as this view's try again: a plain screen wraps this view in a `ScrollView` with a `RefreshControl`; a
 * list screen gives its `FlatList` the refresh control and renders this view as the list's header, with the rows
 * as the list's data rather than as this view's content.
 */
export const RequestView = <A,>({
  result,
  gate,
  onSignInAgain,
  isEmpty = () => false,
  children,
}: {
  readonly result: AsyncResult.AsyncResult<A, ClientFailure>;
  readonly gate: RefreshGate;
  /** The sign-in prompt of adr-004 decision 13, opened by the "sign in again" step. */
  readonly onSignInAgain: () => void;
  readonly isEmpty?: (content: A) => boolean;
  readonly children: (content: A) => ReactNode;
}) => {
  const content = AsyncResult.value(result);
  const failure = shownFailure(result);
  const loading = Option.isNone(content) && failure === undefined;
  const refreshing = isRefreshing(result);
  useRetryOnSignIn(failure?.kind === 'signed-out', gate.refreshUnlessWaiting);

  return (
    <View style={styles.states}>
      {loading ? <Waiting mode="area" text={loadingText} /> : null}
      {refreshing ? <Waiting mode="line" text={refreshingText} /> : null}
      {failure === undefined ? null : (
        <FailureNotice
          failure={failure}
          onTryAgain={gate.refreshUnlessWaiting}
          onSignInAgain={onSignInAgain}
        />
      )}
      <HeldNotice until={gate.heldUntil} />
      {Option.match(content, {
        onNone: () => null,
        onSome: (value) =>
          isEmpty(value) ? <Text style={styles.away}>{emptyText}</Text> : children(value),
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  states: { gap: space[3] },
  away: { marginTop: space[12] },
});
