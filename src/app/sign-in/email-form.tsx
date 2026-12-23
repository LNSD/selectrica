import { Option } from 'effect';
import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { TextField } from '../../design/text-field';
import { type FailureMessage, tryAgainLabel } from '../request-state/messages';
import { type EmailAddress, emailIn, type SignInAttempt } from './attempt';
import {
  cannotBeReached,
  emailLabel,
  enterEmail,
  haveCodeLabel,
  sendCodeLabel,
  sendingText,
} from './messages';

/**
 * The email a code is sent to, with asking for one and going on with one already sent. While not `shown` it draws
 * nothing, and its problems are gone when it is shown again.
 */
export const EmailForm = ({
  attempt,
  shown,
  typed,
  onType,
  helper,
}: {
  readonly attempt: SignInAttempt;
  readonly shown: boolean;
  readonly typed: string;
  readonly onType: (text: string) => void;
  readonly helper?: string;
}) => {
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<FailureMessage | 'unreachable' | undefined>(undefined);
  const { task, enterCode } = attempt;

  const clear = () => {
    setProblem(undefined);
    setFieldError(undefined);
  };
  useEffect(() => {
    if (shown) return;
    setProblem(undefined);
    setFieldError(undefined);
  }, [shown]);

  /** Goes on with the typed email, or asks for one. */
  const withEmail = (go: (email: EmailAddress) => void) => () => {
    clear();
    Option.match(emailIn(typed), {
      onNone: () => setFieldError(enterEmail.what),
      onSome: go,
    });
  };

  const ask = withEmail(async (email) => {
    const before = attempt.codeFor;
    const reply = await attempt.askForCode(email);
    if (reply === undefined) return;
    if (reply === 'sent') return attempt.enterAskedCode(email, before);
    // A code sent moments ago can still be entered.
    if (reply.failure.kind === 'too-many-requests')
      return attempt.enterAskedCode(email, before, reply.told);
    if (reply.failure.kind !== 'unreachable') return setProblem(reply.told);
    // Told below the field, where the keyboard would cover it.
    Keyboard.dismiss();
    setProblem('unreachable');
  });

  if (!shown) return null;
  return (
    <>
      <TextField
        label={emailLabel}
        kind="email"
        value={typed}
        onChangeText={(next) => {
          clear();
          onType(next);
        }}
        helper={helper}
        error={fieldError}
        returnKeyType="send"
        onSubmitEditing={ask}
      />
      {problem === 'unreachable' ? (
        <Message
          kind="error"
          title={cannotBeReached.what}
          body={cannotBeReached.emailKept}
          actions={<Button kind="primary" label={tryAgainLabel} onPress={ask} />}
        />
      ) : (
        <>
          {problem === undefined ? null : (
            <Message kind="error" title={problem.what} body={problem.next} />
          )}
          <Button
            kind="primary"
            label={sendCodeLabel}
            onPress={ask}
            disabled={task !== undefined && task !== 'asking'}
            busy={task === 'asking'}
            taskText={sendingText}
          />
        </>
      )}
      <NavigationRow title={haveCodeLabel} onPress={withEmail((email) => enterCode(email))} />
    </>
  );
};
