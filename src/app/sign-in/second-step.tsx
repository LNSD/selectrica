import { useState } from 'react';
import { View } from 'react-native';
import type { SecondStep, SecondStepMethod } from '../../client/sign-in';
import { Button } from '../../design/button';
import { CodeField } from '../../design/code-field';
import { TextAction } from '../../design/link';
import { Message } from '../../design/message';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';
import { FormPage } from '../form-page';
import type { SignInAttempt } from './attempt';
import { useCheckedCode } from './code-entry';
import {
  authenticatorIntro,
  authenticatorLabel,
  checkingCodeText,
  passkeyNote,
  recoveryIntro,
  recoveryLabel,
  refusedAuthenticatorCode,
  refusedRecoveryCode,
  secondStepFailure,
  secondStepHeading,
  secondStepOver,
  signInLabel,
  startAgainLabel,
  useAuthenticatorLabel,
  useRecoveryLabel,
} from './messages';

/** The digits of an authenticator code: always six (upstream `server/internal/auth/two_factor.go` at `54933bff`). */
const authenticatorLength = 6;

/**
 * Passing the second step of a sign-in: a whole page with `steps`, or part of the prompt's form without. What is
 * entered is held here only. The step itself is the attempt's, so it is still there after the person went to another app
 * for the code.
 */
export const SecondStepEntry = ({
  attempt,
  step,
  email,
  steps,
  onStartAgain,
}: {
  readonly attempt: SignInAttempt;
  readonly step: SecondStep | 'over';
  readonly email: string;
  readonly steps?: { readonly names: ReadonlyArray<string>; readonly active: number };
  readonly onStartAgain: () => void;
}) => {
  if (step !== 'over')
    return (
      <CodeForStep
        attempt={attempt}
        step={step}
        email={email}
        steps={steps}
        onStartAgain={onStartAgain}
      />
    );
  const over = (
    <Message
      kind="error"
      title={secondStepOver.what}
      body={secondStepOver.next}
      actions={<Button kind="primary" label={startAgainLabel} onPress={onStartAgain} />}
    />
  );
  return steps === undefined ? over : <FormPage steps={steps}>{over}</FormPage>;
};

const CodeForStep = ({
  attempt,
  step,
  email,
  steps,
  onStartAgain,
}: {
  readonly attempt: SignInAttempt;
  readonly step: SecondStep;
  readonly email: string;
  readonly steps?: { readonly names: ReadonlyArray<string>; readonly active: number };
  readonly onStartAgain: () => void;
}) => {
  const hasAuthenticator = step.methods.includes('totp');
  const [method, setMethod] = useState<SecondStepMethod>(
    hasAuthenticator ? 'totp' : 'recovery_code',
  );
  const { task } = attempt;
  const checking = task === 'checking-code';
  const { code, ready, refused, problem, check, edit, clear } = useCheckedCode({
    task,
    length: method === 'totp' ? authenticatorLength : undefined,
    send: (entered) => attempt.checkSecondStep(step, method, entered),
    explain: secondStepFailure,
  });
  const change = (next: SecondStepMethod) => {
    setMethod(next);
    clear();
  };

  const signIn = (
    <Button
      kind="primary"
      label={signInLabel}
      onPress={check}
      disabled={!ready && !checking}
      busy={checking}
      taskText={checkingCodeText}
    />
  );
  const fields = (
    <>
      <View>
        <Text variant="heading">{secondStepHeading}</Text>
        <Text>{method === 'totp' ? authenticatorIntro(email) : recoveryIntro(email)}</Text>
      </View>
      {!hasAuthenticator && step.methods.includes('passkey') ? <Text>{passkeyNote}</Text> : null}
      {method === 'totp' ? (
        <CodeField
          label={authenticatorLabel}
          labelHidden={steps !== undefined}
          length={authenticatorLength}
          value={code}
          onChangeCode={edit}
          onSubmit={check}
          error={refused ? refusedAuthenticatorCode : undefined}
          disabled={checking}
          autoFocus
        />
      ) : (
        <TextField
          label={recoveryLabel}
          kind="code"
          value={code}
          onChangeText={edit}
          error={refused ? refusedRecoveryCode : undefined}
          disabled={checking}
          disableFullscreenUI
          autoFocus
          returnKeyType="go"
          onSubmitEditing={check}
        />
      )}
      {problem === undefined ? null : (
        <Message kind="error" title={problem.what} body={problem.next} />
      )}
    </>
  );
  const others = (
    <>
      {hasAuthenticator ? (
        <TextAction
          label={method === 'totp' ? useRecoveryLabel : useAuthenticatorLabel}
          onPress={() => change(method === 'totp' ? 'recovery_code' : 'totp')}
          disabled={checking}
        />
      ) : null}
      <TextAction label={startAgainLabel} onPress={onStartAgain} disabled={checking} />
    </>
  );
  return steps === undefined ? (
    <>
      {fields}
      {signIn}
      {others}
    </>
  ) : (
    <FormPage steps={steps} action={signIn}>
      {fields}
      {others}
    </FormPage>
  );
};
