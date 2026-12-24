import { DateTime, Duration } from 'effect';
import { useEffect, useLayoutEffect, useState } from 'react';
import { AppState, Keyboard } from 'react-native';
import type { FailureMessage } from '../request-state/messages';
import { type EmailAddress, isOver, type SignInAttempt, type Wait } from './attempt';
import { refusedCode, resendAction, signInFailure } from './messages';

/** The digits of an emailed code: always six (upstream `server/internal/handler/auth.go`, `generateCode`, at `fbd8b03`). */
export const codeLength = 6;

/** The milliseconds left of `wait`, read again each second, or nothing once it is over. */
const useTimeLeft = (wait: Wait | undefined): number | undefined => {
  const [now, setNow] = useState(DateTime.nowUnsafe);
  const left =
    wait === undefined || isOver(wait, now)
      ? undefined
      : Duration.toMillis(DateTime.distance(now, wait.until));
  const waiting = left !== undefined;

  // A wait can begin long after the page opened, and is measured from the time it is now.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the clock is read again for each new wait.
  useLayoutEffect(() => setNow(DateTime.nowUnsafe()), [wait]);

  // Reads the clock again when the second shown ends, so the time left always comes from the deadline. `now` is new on
  // each reading, so a timer that fires early sets another.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above.
  useEffect(() => {
    if (left === undefined) return;
    const timer = setTimeout(() => setNow(DateTime.nowUnsafe()), left % 1000 || 1000);
    return () => clearTimeout(timer);
  }, [left, now]);

  // Timers stand still in the background, so the clock is read at once on return.
  useEffect(() => {
    if (!waiting) return;
    const moves = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(DateTime.nowUnsafe());
    });
    return () => moves.remove();
  }, [waiting]);

  return left;
};

/**
 * Entering a code sent to `email`: its digits, checking them and asking for a new code. The digits are held here and
 * nowhere else, so they go when what shows them closes (adr-014 decision 16).
 */
export const useCodeEntry = (attempt: SignInAttempt, email: EmailAddress) => {
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<FailureMessage | undefined>(undefined);
  /** The code was not checked, because the server could not be reached. */
  const [unreachable, setUnreachable] = useState(false);
  const left = useTimeLeft(attempt.waitOf(email));

  // From asking for the code on the page before, whose reply can come while this one is open.
  const told = attempt.codeFor?.problem;
  useEffect(() => setProblem(told), [told]);

  const clearProblem = () => {
    setProblem(undefined);
    setUnreachable(false);
  };

  return {
    code,
    /** Every digit is in, and nothing else is running. */
    ready: code.length === codeLength && attempt.task === undefined,
    fieldError,
    problem,
    unreachable,
    /** Asking for a new code, which counts down while it may not be done yet. */
    resend: { ...resendAction(left), waiting: left !== undefined },
    edit: (next: string) => {
      setCode(next);
      setFieldError(undefined);
      clearProblem();
    },
    check: async () => {
      // The keyboard's own key reaches here too, while "Sign in" is off.
      if (attempt.task !== undefined || code.length < codeLength) return;
      setFieldError(undefined);
      clearProblem();
      const failure = await attempt.checkCode(email, code);
      if (failure === undefined) return;
      if (failure.kind === 'not-accepted') return setFieldError(refusedCode);
      // Told below the field, where the keyboard would cover it.
      Keyboard.dismiss();
      setUnreachable(failure.kind === 'unreachable');
      setProblem(signInFailure(failure, DateTime.nowUnsafe()));
    },
    askAgain: async () => {
      if (attempt.task !== undefined) return;
      // A refused code stays refused until its digits change or a new code is sent.
      clearProblem();
      const reply = await attempt.askForCode(email);
      if (reply === undefined) return;
      if (reply !== 'sent') return setProblem(reply.told);
      setFieldError(undefined);
      // Digits typed since are kept: the email can arrive before this reply.
      setCode((typed) => (typed === code ? '' : typed));
    },
  };
};
