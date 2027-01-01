import { useIsFocused } from '@react-navigation/native';
import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { CodeField } from '../../design/code-field';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { useActiveUrl } from '../session';
import { attemptIn, type EmailAddress, type SignInAttempt, useAttempt } from './attempt';
import { codeLength, useCodeEntry } from './code-entry';
import type { FormServer } from './completion';
import { useEmailDraft } from './draft';
import { EmailForm } from './email-form';
import {
  changeEmailLabel,
  checkingCodeText,
  codeLabel,
  codeSentTo,
  sendingText,
  signInLabel,
  tokenIntro,
  useEmailLabel,
  useTokenLabel,
} from './messages';
import { NotSavedMessage } from './not-saved';
import { SecondStepEntry } from './second-step';
import { TokenForm } from './token';

/**
 * Signing in again on the active server, all in one form, as the sign-in prompt shows it over the screen it
 * interrupted. A first sign-in is on pages of its own (`pages.tsx`). Both methods stay mounted, so what was entered in one
 * survives a look at the other. `onSignedIn` runs once the sign-in is saved and the form's screen is in front: under
 * another screen it waits for the person to return, and after they left the form it never runs, so a late reply moves
 * nobody.
 */
export const SignInForm = ({ onSignedIn }: { readonly onSignedIn: () => void }) => {
  const url = useActiveUrl();
  // The active server can change under an open form: what was typed for one server is never offered to another.
  return <ServerForm key={url} form={{ on: 'active', url }} onSignedIn={onSignedIn} />;
};

/** The form for one server, which `SignInForm` replaces with an empty one when that server changes. */
const ServerForm = ({
  form,
  onSignedIn,
}: {
  readonly form: FormServer;
  readonly onSignedIn: () => void;
}) => {
  const attempt = useAttempt(form);
  const [method, setMethod] = useState<'email-code' | 'token'>('email-code');
  const [typed, setTyped] = useState('');
  const keep = useEmailDraft(form, (kept) => {
    setTyped(kept.email);
    attempt.resume(attemptIn(kept));
  });

  const signedIn = attempt.signedInAs !== undefined;
  const focused = useIsFocused();
  const finish = useEffectEvent(onSignedIn);
  useEffect(() => {
    if (signedIn && focused) finish();
  }, [signedIn, focused]);

  const { codeFor } = attempt;
  const shown = attempt.notSaved === undefined ? method : undefined;
  const entersEmail = shown === 'email-code' && codeFor === undefined;
  return (
    <View style={styles.form}>
      <NotSavedMessage attempt={attempt} />
      {codeFor?.secondStep !== undefined ? (
        <SecondStepEntry
          attempt={attempt}
          step={codeFor.secondStep}
          email={codeFor.email}
          onStartAgain={attempt.leaveCode}
        />
      ) : codeFor !== undefined ? (
        <CodeStep
          // A code belongs to the email it was sent to.
          key={codeFor.email}
          attempt={attempt}
          email={codeFor.email}
          shown={shown === 'email-code'}
        />
      ) : null}
      <EmailForm
        attempt={attempt}
        shown={entersEmail}
        typed={typed}
        onType={(next) => {
          setTyped(next);
          keep(next.trim());
        }}
      />
      {entersEmail ? (
        <NavigationRow title={useTokenLabel} onPress={() => setMethod('token')} />
      ) : null}
      {shown === 'token' ? <Text>{tokenIntro}</Text> : null}
      <TokenForm attempt={attempt} shown={shown === 'token'} />
      {shown === 'token' ? (
        <NavigationRow title={useEmailLabel} onPress={() => setMethod('email-code')} />
      ) : null}
    </View>
  );
};

const CodeStep = ({
  attempt,
  email,
  shown,
}: {
  readonly attempt: SignInAttempt;
  readonly email: EmailAddress;
  readonly shown: boolean;
}) => {
  const entry = useCodeEntry(attempt, email);
  const { task } = attempt;
  if (!shown) return null;
  return (
    <>
      <Text>{codeSentTo(email)}</Text>
      <CodeField
        label={codeLabel}
        length={codeLength}
        value={entry.code}
        onChangeCode={entry.edit}
        onSubmit={entry.check}
        error={entry.fieldError}
        // Not while a code is being sent: a field that opens disabled takes no focus, and the number pad stays closed.
        disabled={task === 'checking-code'}
        autoFocus
      />
      {entry.problem === undefined ? null : (
        <Message kind="error" title={entry.problem.what} body={entry.problem.next} />
      )}
      <Button
        kind="primary"
        label={signInLabel}
        onPress={entry.check}
        disabled={!entry.ready && task !== 'checking-code'}
        busy={task === 'checking-code'}
        taskText={checkingCodeText}
      />
      <Button
        kind="secondary"
        label={entry.resend.label}
        name={entry.resend.name}
        onPress={entry.askAgain}
        disabled={entry.resend.waiting || (task !== undefined && task !== 'asking')}
        busy={task === 'asking'}
        taskText={sendingText}
      />
      <NavigationRow title={changeEmailLabel} onPress={attempt.leaveCode} />
    </>
  );
};

const styles = StyleSheet.create({ form: { gap: space[4] } });
