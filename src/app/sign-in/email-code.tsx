import { useAtomSet } from '@effect/atom-react';
import { DateTime, Duration, Effect, Exit, Option, Schema } from 'effect';
import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import { sendCode, verifyCode } from '../../client/sign-in';
import { Button } from '../../design/button';
import { CodeField } from '../../design/code-field';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';
import { appRuntime } from '../../runtime/runtime';
import { Session } from '../../services/session';
import type { FailureMessage } from '../request-state/messages';
import { completeWith, type Ending, type FormServer, failureIn, sessionOn } from './completion';
import { useEmailDraft } from './draft';
import {
  changeEmailLabel,
  checkingCodeText,
  codeLabel,
  codeSentTo,
  emailIntro,
  emailLabel,
  enterEmail,
  haveCodeLabel,
  refusedCode,
  resendAt,
  resendLabel,
  sendCodeLabel,
  sendFailure,
  sendingText,
  signInFailure,
  signInLabel,
  useTokenLabel,
} from './messages';

/**
 * How long after a code is asked for a new one may be: the server refuses another within a minute and says no wait
 * (adr-014, "Server evidence"), so the app keeps this one.
 */
export const resendWait = Duration.minutes(1);

/** The digits of an emailed code: always six (upstream `server/internal/handler/auth.go`, `generateCode`, at `fbd8b03`). */
const codeLength = 6;

/** An email a code can be sent to or checked for: never empty, and trimmed by `emailIn`. The server judges the rest. */
const EmailAddress = Schema.NonEmptyString.pipe(Schema.brand('EmailAddress'));
type EmailAddress = typeof EmailAddress.Type;
const decodeEmail = Schema.decodeUnknownOption(EmailAddress);
const emailIn = (text: string) => decodeEmail(text.trim());

/**
 * Where the person is. Entering a code needs the email it was sent to, and only that step holds a code. When a code
 * was last asked for is not part of it: a code may have been asked for elsewhere.
 */
type Step =
  | { readonly at: 'email'; readonly email?: never; readonly code?: never }
  | { readonly at: 'code'; readonly email: EmailAddress; readonly code: string };

const askForCode = appRuntime.fn(
  ({ form, email }: { readonly form: FormServer; readonly email: EmailAddress }) =>
    Effect.gen(function* () {
      const requestedAt = yield* DateTime.now;
      yield* sendCode(yield* sessionOn(form), email);
      yield* (yield* Session).saveDraft(form.on, { email, requestedAt });
      return requestedAt;
    }).pipe(Effect.withSpan('sign-in.ask-for-code')),
);

const checkCode = appRuntime.fn(
  ({
    form,
    email,
    code,
  }: {
    readonly form: FormServer;
    readonly email: EmailAddress;
    readonly code: string;
  }) =>
    completeWith(form, (server) =>
      Effect.map(verifyCode(server, email, code), ({ token, user }) => ({
        secret: token,
        kind: 'session' as const,
        account: user,
      })),
    ).pipe(Effect.withSpan('sign-in.check-code')),
);

/** When a new code may be asked for: none before any request. */
const resendTime = (requestedAt: Option.Option<DateTime.Utc>) =>
  Option.map(requestedAt, DateTime.addDuration(resendWait));

/** Whether a new code may be asked for now; a clock moved back before the request allows it. */
const mayResend = (requestedAt: Option.Option<DateTime.Utc>, now: DateTime.Utc) =>
  Option.match(requestedAt, {
    onNone: () => true,
    onSome: (at) =>
      DateTime.isLessThan(now, at) ||
      DateTime.isGreaterThanOrEqualTo(now, DateTime.addDuration(at, resendWait)),
  });

/**
 * Signing in with an emailed code. It owns the email and code fields, asking for a code and checking one. The email
 * and the time its code was asked for are kept on the phone; the code never is (adr-014 decision 16). While not
 * `shown` it draws nothing and keeps its step, so a code sent meanwhile is waiting to be entered on return.
 */
export const EmailCodeMethod = ({
  form,
  shown,
  busy,
  onBusy,
  onAccepted,
  onUseToken,
}: {
  readonly form: FormServer;
  readonly shown: boolean;
  /** Whether either method has a request running: nothing else is sent until it ends. */
  readonly busy: boolean;
  readonly onBusy: (busy: boolean) => void;
  readonly onAccepted: (ending: Ending) => void;
  readonly onUseToken: () => void;
}) => {
  const ask = useAtomSet(askForCode, { mode: 'promiseExit' });
  const check = useAtomSet(checkCode, { mode: 'promiseExit' });

  const [step, setStep] = useState<Step>({ at: 'email' });
  const [typedEmail, setTypedEmail] = useState('');
  const [requestedAt, setRequestedAt] = useState(Option.none<DateTime.Utc>());
  const [problem, setProblem] = useState<FailureMessage | undefined>(undefined);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [now, setNow] = useState(DateTime.nowUnsafe);

  // The kept email, and the code step when a code was asked for, as they were before a restart.
  const keep = useEmailDraft(form, (kept) => {
    setTypedEmail(kept.email);
    const email = emailIn(kept.email);
    if (kept.requestedAt === undefined || Option.isNone(email)) return;
    setRequestedAt(Option.some(kept.requestedAt));
    setStep({ at: 'code', email: email.value, code: '' });
  });

  // Turns "Send a new code" on by itself when the wait ends.
  useEffect(() => {
    const at = resendTime(requestedAt);
    if (step.at !== 'code' || mayResend(requestedAt, now) || Option.isNone(at)) return;
    const left = Duration.toMillis(DateTime.distance(now, at.value));
    const timer = setTimeout(() => setNow(DateTime.nowUnsafe()), left);
    return () => clearTimeout(timer);
  }, [step.at, requestedAt, now]);

  const clear = () => {
    setProblem(undefined);
    setFieldError(undefined);
  };

  const sendTo = async (email: EmailAddress) => {
    if (busy) return;
    // A refused code stays refused until its digits change or a new code is sent.
    setProblem(undefined);
    onBusy(true);
    const exit = await ask({ form, email });
    onBusy(false);
    setNow(DateTime.nowUnsafe());
    if (Exit.isSuccess(exit)) {
      setFieldError(undefined);
      setRequestedAt(Option.some(exit.value));
      setStep({ at: 'code', email, code: '' });
      return;
    }
    const failure = failureIn(exit);
    if (Option.isNone(failure)) return;
    // A code sent moments ago can still be entered; the wait for a new one counts from the kept request.
    if (failure.value.kind === 'too-many-requests')
      setStep((current) => (current.at === 'code' ? current : { at: 'code', email, code: '' }));
    setProblem(sendFailure(failure.value, resendTime(requestedAt)));
  };

  const signIn = async ({ email, code }: Extract<Step, { at: 'code' }>) => {
    // Enter reaches here too, while "Sign in" is off.
    if (busy || code.length < codeLength) return;
    clear();
    onBusy(true);
    const exit = await check({ form, email, code });
    onBusy(false);
    if (Exit.isSuccess(exit)) return onAccepted(exit.value);
    const failure = failureIn(exit);
    if (Option.isNone(failure)) return;
    if (failure.value.kind === 'not-accepted') return setFieldError(refusedCode);
    // Told below the field, where the keyboard would cover it.
    Keyboard.dismiss();
    setProblem(signInFailure(failure.value));
  };

  /** Goes on with the typed email, or asks for one. */
  const withEmail = (go: (email: EmailAddress) => void) => () => {
    clear();
    Option.match(emailIn(typedEmail), {
      onNone: () => setFieldError(enterEmail.what),
      onSome: go,
    });
  };

  if (!shown) return null;

  const problemNotice =
    problem === undefined ? null : (
      <Message kind="error" title={problem.what} body={problem.next} />
    );

  if (step.at === 'code') {
    const canResend = mayResend(requestedAt, now);
    // The time a new code may be asked for, while it may not yet.
    const wait = canResend
      ? undefined
      : Option.getOrUndefined(Option.map(resendTime(requestedAt), resendAt));
    return (
      <>
        <Text>{codeSentTo(step.email)}</Text>
        <CodeField
          label={codeLabel}
          length={codeLength}
          value={step.code}
          onChangeCode={(code) => {
            setStep({ ...step, code });
            clear();
          }}
          onSubmit={() => signIn(step)}
          error={fieldError}
          disabled={busy}
          autoFocus
        />
        {problemNotice}
        <Button
          kind="primary"
          label={signInLabel}
          onPress={() => signIn(step)}
          disabled={step.code.length < codeLength}
          busy={busy}
          taskText={checkingCodeText}
        />
        <Button
          kind="secondary"
          label={resendLabel}
          onPress={() => sendTo(step.email)}
          disabled={busy || !canResend}
        />
        {wait === undefined ? null : <Text color="textSecondary">{wait}</Text>}
        <NavigationRow
          title={changeEmailLabel}
          onPress={() => {
            clear();
            setStep({ at: 'email' });
          }}
        />
      </>
    );
  }

  return (
    <>
      <Text>{emailIntro}</Text>
      <TextField
        label={emailLabel}
        kind="email"
        value={typedEmail}
        onChangeText={(next) => {
          setTypedEmail(next);
          clear();
          keep(next.trim());
        }}
        error={fieldError}
        returnKeyType="send"
        onSubmitEditing={withEmail(sendTo)}
      />
      {problemNotice}
      <Button
        kind="primary"
        label={sendCodeLabel}
        onPress={withEmail(sendTo)}
        busy={busy}
        taskText={sendingText}
      />
      <NavigationRow
        title={haveCodeLabel}
        onPress={withEmail((email) => setStep({ at: 'code', email, code: '' }))}
      />
      <NavigationRow
        title={useTokenLabel}
        onPress={() => {
          clear();
          onUseToken();
        }}
      />
    </>
  );
};
