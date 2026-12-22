import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Cause, Effect, Exit, Option, Redacted } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { readAccountWith } from '../../client/account';
import { type ClientFailure, failureOf } from '../../client/failure';
import { sendCode, verifyCode } from '../../client/sign-in';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';
import { appRuntime } from '../../runtime/runtime';
import { type Completion, Session } from '../../services/session';
import type { FailureMessage } from '../request-state/messages';
import {
  changeEmailLabel,
  checkingCodeText,
  checkingTokenText,
  codeLabel,
  codeSentTo,
  emailIntro,
  emailLabel,
  enterCode,
  enterEmail,
  enterToken,
  haveCodeLabel,
  notAToken,
  resendAt,
  resendLabel,
  sendCodeLabel,
  sendFailure,
  sendingText,
  signInLabel,
  tokenFailure,
  tokenIntro,
  tokenLabel,
  useEmailLabel,
  useTokenLabel,
  verifyFailure,
} from './messages';

/**
 * How long after a code is asked for a new one may be: the server refuses another within a minute and says no wait
 * (adr-014, "Server evidence"), so the app keeps this one.
 */
export const resendWait = 60_000;

/** The prefix every personal access token starts with (adr-014 decision 4). */
const tokenPrefix = 'mul_';

const draft = appRuntime.atom(
  Effect.gen(function* () {
    return yield* (yield* Session).draft;
  }),
);

const askForCode = appRuntime.fn((email: string) =>
  Effect.gen(function* () {
    const requestedAt = Date.now();
    yield* sendCode(email);
    yield* (yield* Session).saveDraft({ email, requestedAt });
    return requestedAt;
  }).pipe(Effect.withSpan('sign-in.ask-for-code')),
);

const checkCode = appRuntime.fn(({ email, code }: { email: string; code: string }) =>
  Effect.gen(function* () {
    const reply = yield* verifyCode(email, code);
    return yield* (yield* Session).complete(Redacted.make(reply.token), 'session', reply.user);
  }).pipe(Effect.withSpan('sign-in.check-code')),
);

const checkToken = appRuntime.fn((token: string) =>
  Effect.gen(function* () {
    const secret = Redacted.make(token);
    // Checked against the account before it is saved (adr-014 decision 4).
    const account = yield* readAccountWith(secret);
    return yield* (yield* Session).complete(secret, 'token', account);
  }).pipe(Effect.withSpan('sign-in.check-token')),
);

const keepEmail = appRuntime.fn((email: string) =>
  Effect.gen(function* () {
    // A typed email is kept with no request time until a code is asked for.
    yield* (yield* Session).saveDraft({ email });
  }),
);

type Step = 'email' | 'code' | 'token';

/** The failure a sign-in call ended with, unless it was only interrupted. */
const failed = <A,>(exit: Exit.Exit<A, ClientFailure>) =>
  Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)
    ? Option.some(failureOf(exit.cause))
    : Option.none();

/** When a new code may be asked for: none before any request. */
const resendTime = (requestedAt: Option.Option<number>) =>
  Option.map(requestedAt, (at) => at + resendWait);

/** Whether a new code may be asked for now; a clock moved back before the request allows it. */
const mayResend = (requestedAt: Option.Option<number>, now: number) =>
  Option.match(requestedAt, {
    onNone: () => true,
    onSome: (at) => now < at || now >= at + resendWait,
  });

/**
 * Signing in with an emailed code or a pasted personal access token (prd-007, "Connect and sign in"). The email and
 * the time its code was asked for are kept on the phone until sign-in succeeds; the code and the token never are
 * (adr-014 decision 16). `onSignedIn` runs once the sign-in is saved.
 */
export const SignInForm = ({ onSignedIn }: { readonly onSignedIn: () => void }) => {
  const kept = useAtomValue(draft);
  const ask = useAtomSet(askForCode, { mode: 'promiseExit' });
  const verify = useAtomSet(checkCode, { mode: 'promiseExit' });
  const verifyToken = useAtomSet(checkToken, { mode: 'promiseExit' });
  const keep = useAtomSet(keepEmail);

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [requestedAt, setRequestedAt] = useState(Option.none<number>());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<FailureMessage | undefined>(undefined);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [now, setNow] = useState(Date.now());
  const [restored, setRestored] = useState(false);

  // The kept email, and the code step when a code was asked for, as they were before a restart.
  useEffect(() => {
    if (restored || !AsyncResult.isSuccess(kept)) return;
    setRestored(true);
    if (Option.isNone(kept.value)) return;
    const saved = kept.value.value;
    setEmail(saved.email);
    if (saved.requestedAt === undefined) return;
    setRequestedAt(Option.some(saved.requestedAt));
    setStep('code');
  }, [kept, restored]);

  // Turns "Send a new code" on by itself when the wait ends.
  useEffect(() => {
    const at = resendTime(requestedAt);
    if (step !== 'code' || mayResend(requestedAt, now) || Option.isNone(at)) return;
    const timer = setTimeout(() => setNow(Date.now()), at.value - now);
    return () => clearTimeout(timer);
  }, [step, requestedAt, now]);

  const clear = () => {
    setProblem(undefined);
    setFieldError(undefined);
  };

  const finish = (completion: Completion) => {
    if (completion === 'signed-in') onSignedIn();
  };

  const sendTo = async (address: string) => {
    clear();
    const trimmed = address.trim();
    if (trimmed === '') return setFieldError(enterEmail.what);
    setBusy(true);
    const exit = await ask(trimmed);
    setBusy(false);
    setNow(Date.now());
    if (Exit.isSuccess(exit)) {
      setRequestedAt(Option.some(exit.value));
      setCode('');
      setStep('code');
      return;
    }
    const failure = failed(exit);
    if (Option.isNone(failure)) return;
    // A code sent moments ago can still be entered; the wait for a new one counts from the kept request.
    if (failure.value.kind === 'too-many-requests') setStep('code');
    setProblem(sendFailure(failure.value, Option.getOrUndefined(resendTime(requestedAt))));
  };

  const signInWithCode = async () => {
    clear();
    const entered = code.trim();
    if (entered === '') return setFieldError(enterCode.what);
    setBusy(true);
    const exit = await verify({ email: email.trim(), code: entered });
    setBusy(false);
    if (Exit.isSuccess(exit)) return finish(exit.value);
    const failure = failed(exit);
    if (Option.isSome(failure)) setProblem(verifyFailure(failure.value));
  };

  const signInWithToken = async () => {
    clear();
    const pasted = token.trim();
    if (pasted === '') return setFieldError(enterToken.what);
    // Refused here, before anything is sent (adr-014 decision 4).
    if (!pasted.startsWith(tokenPrefix)) return setProblem(notAToken);
    setBusy(true);
    const exit = await verifyToken(pasted);
    setBusy(false);
    if (Exit.isSuccess(exit)) return finish(exit.value);
    const failure = failed(exit);
    if (Option.isSome(failure)) setProblem(tokenFailure(failure.value));
  };

  const problemNotice =
    problem === undefined ? null : (
      <Message kind="error" title={problem.what} body={problem.next} />
    );

  if (step === 'token')
    return (
      <View style={styles.form}>
        <Text>{tokenIntro}</Text>
        <TextField
          label={tokenLabel}
          kind="token"
          value={token}
          onChangeText={(text) => {
            setToken(text);
            clear();
          }}
          error={fieldError}
          returnKeyType="go"
          onSubmitEditing={signInWithToken}
        />
        {problemNotice}
        <Button
          kind="primary"
          label={signInLabel}
          onPress={signInWithToken}
          busy={busy}
          taskText={checkingTokenText}
        />
        <NavigationRow
          title={useEmailLabel}
          onPress={() => {
            clear();
            setStep('email');
          }}
        />
      </View>
    );

  if (step === 'code') {
    const canResend = mayResend(requestedAt, now);
    // The time a new code may be asked for, while it may not yet.
    const wait = canResend
      ? undefined
      : Option.getOrUndefined(Option.map(resendTime(requestedAt), resendAt));
    return (
      <View style={styles.form}>
        <Text>{codeSentTo(email.trim())}</Text>
        <TextField
          label={codeLabel}
          kind="code"
          value={code}
          onChangeText={(text) => {
            setCode(text);
            clear();
          }}
          error={fieldError}
          returnKeyType="go"
          onSubmitEditing={signInWithCode}
        />
        {problemNotice}
        <Button
          kind="primary"
          label={signInLabel}
          onPress={signInWithCode}
          busy={busy}
          taskText={checkingCodeText}
        />
        <Button
          kind="secondary"
          label={resendLabel}
          onPress={() => sendTo(email)}
          disabled={busy || !canResend}
          hint={wait}
        />
        {wait === undefined ? null : <Text color="textSecondary">{wait}</Text>}
        <NavigationRow
          title={changeEmailLabel}
          onPress={() => {
            clear();
            setCode('');
            setStep('email');
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.form}>
      <Text>{emailIntro}</Text>
      <TextField
        label={emailLabel}
        kind="email"
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          clear();
          keep(text.trim());
        }}
        error={fieldError}
        returnKeyType="send"
        onSubmitEditing={() => sendTo(email)}
      />
      {problemNotice}
      <Button
        kind="primary"
        label={sendCodeLabel}
        onPress={() => sendTo(email)}
        busy={busy}
        taskText={sendingText}
      />
      <NavigationRow
        title={haveCodeLabel}
        onPress={() => {
          clear();
          if (email.trim() === '') return setFieldError(enterEmail.what);
          setCode('');
          setStep('code');
        }}
      />
      <NavigationRow
        title={useTokenLabel}
        onPress={() => {
          clear();
          setStep('token');
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({ form: { gap: space[4] } });
