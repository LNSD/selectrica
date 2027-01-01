import { DateTime, Duration } from 'effect';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';
import type { Failure } from '../../client/failure';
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

/** A code as it stands. */
interface Entered {
  readonly code: string;
  /** The last digit is in and the code has not been checked since. */
  readonly due: boolean;
  /** The server refused this code. */
  readonly refused: boolean;
}

const nothingEntered: Entered = { code: '', due: false, refused: false };

/**
 * Entering a code and checking it with `send`. One of a known `length` is checked once by itself when its last digit is in;
 * any other only when the person asks. The code is held here and nowhere else, so it goes when what shows it closes
 * (adr-014 decision 16).
 */
export const useCheckedCode = ({
  task,
  length,
  send,
  explain,
}: {
  readonly task: SignInAttempt['task'];
  readonly length: number | undefined;
  readonly send: (code: string) => Promise<Failure | undefined>;
  /** What to tell of a failure other than a refused code. */
  readonly explain: (failure: Failure, now: DateTime.Utc) => FailureMessage;
}) => {
  const [{ code, due, refused }, setEntered] = useState(nothingEntered);
  const [problem, setProblem] = useState<FailureMessage | undefined>(undefined);
  /** The code was not checked, because the server could not be reached. */
  const [unreachable, setUnreachable] = useState(false);

  const clearProblem = () => {
    setProblem(undefined);
    setUnreachable(false);
  };

  /** The whole code is in, the server has not refused it, and nothing else is running. */
  const whole = length === undefined ? code.trim() !== '' : code.length === length;
  const ready = whole && !refused && task === undefined;

  const check = async () => {
    // The keyboard's own key reaches here too, while "Sign in" is off.
    if (!ready) return;
    setEntered((entered) => ({ ...entered, due: false }));
    clearProblem();
    const failure = await send(code.trim());
    if (failure === undefined) return;
    if (failure.kind === 'not-accepted')
      return setEntered((entered) => ({ ...entered, refused: true }));
    // Told below the field, where the keyboard would cover it.
    Keyboard.dismiss();
    setUnreachable(failure.kind === 'unreachable');
    setProblem(explain(failure, DateTime.nowUnsafe()));
  };

  // A code completed while another request runs is checked once that request ends.
  const checkDue = useEffectEvent(check);
  useEffect(() => {
    if (due && task === undefined) void checkDue();
  }, [due, task]);

  return {
    code,
    ready,
    refused,
    problem,
    unreachable,
    setProblem,
    clearProblem,
    check,
    edit: (next: string) => {
      // Not after a token check or a save: once it ends the person may be signed in.
      const checks = task === undefined || task === 'asking';
      // Read against the last keypress and not the last render. The same code put in again, as by a second paste, is not a
      // new one.
      setEntered((entered) =>
        entered.code === next
          ? entered
          : { code: next, due: checks && next.length === length, refused: false },
      );
      if (next !== code) clearProblem();
    },
    /** The code may be checked again, though the server refused it. */
    allowAgain: () => setEntered((entered) => ({ ...entered, refused: false })),
    clear: () => {
      setEntered(nothingEntered);
      clearProblem();
    },
  };
};

/** Entering a code sent to `email`: its digits, checking them and asking for a new code. */
export const useCodeEntry = (attempt: SignInAttempt, email: EmailAddress) => {
  const { task } = attempt;
  const { refused, setProblem, allowAgain, clear, edit, ...entry } = useCheckedCode({
    task,
    length: codeLength,
    send: (code) => attempt.checkCode(email, code),
    explain: signInFailure,
  });
  /** The person put digits in after asking for a new code, even the same ones. */
  const editedSinceAsked = useRef(false);
  const left = useTimeLeft(attempt.waitOf(email));

  // From asking for the code on the page before, whose reply can come while this one is open.
  const told = attempt.codeFor?.problem;
  useEffect(() => setProblem(told), [told, setProblem]);

  return {
    ...entry,
    fieldError: refused ? refusedCode : undefined,
    /** Asking for a new code, which counts down while it may not be done yet. */
    resend: { ...resendAction(left), waiting: left !== undefined },
    edit: (next: string) => {
      editedSinceAsked.current = true;
      edit(next);
    },
    askAgain: async () => {
      if (task !== undefined) return;
      // A refused code stays refused until its digits change or a new code is sent.
      entry.clearProblem();
      editedSinceAsked.current = false;
      const reply = await attempt.askForCode(email);
      if (reply === undefined) return;
      if (reply !== 'sent') return setProblem(reply.told);
      // Digits put in since are kept: the email can arrive before this reply.
      if (editedSinceAsked.current) allowAgain();
      else clear();
    },
  };
};
