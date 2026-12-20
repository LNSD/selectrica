import { Cause, DateTime, Duration, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ReactNode, useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { type ClientFailure, type Failure, unreadable } from '../client/failure';
import { parameters } from '../client/parameters';
import {
  emptyText,
  failureMessage,
  loadingText,
  notSentYet,
  refreshingText,
  signInAgainLabel,
  tryAgainLabel,
} from './messages';

// The shared request states of adr-004 decision 26: loading, empty, failure with its next step, and refreshing,
// rendered from the client's values. Plain platform styling; the design system restyles them later.

// The platform's minimum touch target, in density-independent pixels (NFR-005).
const minimumTarget = Platform.OS === 'ios' ? 44 : 48;

// A failure that is not a `ClientFailure` is a defect of the app. The user is told it as a reply not read; the
// developer gets the cause, which the user's message drops.
const failureOf = (cause: Cause.Cause<ClientFailure>): Failure =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => {
      if (__DEV__) console.error(Cause.pretty(cause));
      return unreadable;
    },
    onSome: (error) => error.failure,
  });

/** The failure a read ended with, unless it is running again or was only interrupted. */
const shownFailure = (result: AsyncResult.AsyncResult<unknown, ClientFailure>) =>
  result._tag === 'Failure' && !result.waiting && !Cause.hasInterruptsOnly(result.cause)
    ? failureOf(result.cause)
    : undefined;

/** Whether a refresh runs over content the screen already shows (FR-079). */
export const isRefreshing = (result: AsyncResult.AsyncResult<unknown, ClientFailure>) =>
  result.waiting && Option.isSome(AsyncResult.value(result));

/** Announces a message to the screen reader once it has stayed for `delay` (NFR-003). */
export const useAnnounce = (
  message: string | undefined,
  delay: Duration.Duration = Duration.zero,
) => {
  useEffect(() => {
    if (message === undefined) return;
    const timer = setTimeout(
      () => AccessibilityInfo.announceForAccessibility(message),
      Duration.toMillis(delay),
    );
    return () => clearTimeout(timer);
  }, [message, delay]);
};

/**
 * Whether a stated wait after a refusal for too many requests is still running (FR-083). `retryAt` comes from
 * Effect's default clock, which reads `Date.now`, so both sides use the same clock.
 */
const pendingWait = (failure: Failure | undefined): Option.Option<DateTime.Utc> =>
  failure?.kind === 'too-many-requests'
    ? Option.filter(failure.retryAt, (at) =>
        DateTime.isGreaterThan(at, DateTime.makeUnsafe(Date.now())),
      )
    : Option.none();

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
      const wait = pendingWait(shownFailure(result));
      setHeldUntil(wait);
      if (Option.isNone(wait)) refresh();
    },
  };
};

export const Action = ({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <Pressable role="button" accessibilityLabel={label} onPress={onPress} style={styles.action}>
    <Text>{label}</Text>
  </Pressable>
);

/** A failure, what failed and its next step, with the control for that step where one applies (FR-014). */
const FailureNotice = ({
  failure,
  onTryAgain,
  onSignInAgain,
}: {
  readonly failure: Failure;
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const { what, next } = failureMessage(failure);
  useAnnounce(`${what} ${next}`);
  return (
    <View role="alert" accessibilityLiveRegion="polite" style={styles.block}>
      <Text>{what}</Text>
      <Text>{next}</Text>
      {failure.nextStep === 'try-again' || failure.nextStep === 'wait' ? (
        <Action label={tryAgainLabel} onPress={onTryAgain} />
      ) : null}
      {failure.nextStep === 'sign-in-again' ? (
        <Action label={signInAgainLabel} onPress={onSignInAgain} />
      ) : null}
    </View>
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

  useAnnounce(
    loading ? loadingText : refreshing ? refreshingText : undefined,
    parameters.announceDelay,
  );
  useAnnounce(Option.match(gate.heldUntil, { onNone: () => undefined, onSome: notSentYet }));

  return (
    <View style={styles.states}>
      {loading ? <Text style={styles.block}>{loadingText}</Text> : null}
      {refreshing ? <Text style={styles.block}>{refreshingText}</Text> : null}
      {failure === undefined ? null : (
        <FailureNotice
          failure={failure}
          onTryAgain={gate.refreshUnlessWaiting}
          onSignInAgain={onSignInAgain}
        />
      )}
      {Option.match(gate.heldUntil, {
        onNone: () => null,
        onSome: (at) => (
          <Text role="alert" style={styles.block}>
            {notSentYet(at)}
          </Text>
        ),
      })}
      {Option.match(content, {
        onNone: () => null,
        onSome: (value) =>
          isEmpty(value) ? <Text style={styles.block}>{emptyText}</Text> : children(value),
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  states: { gap: 12 },
  block: { gap: 8 },
  action: { minHeight: minimumTarget, minWidth: minimumTarget, justifyContent: 'center' },
});
