import { DateTime, Option } from 'effect';
import { useEffect, useState } from 'react';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { TextField } from '../../design/text-field';
import type { FailureMessage } from '../request-state/messages';
import { accessTokenIn, type SignInAttempt } from './attempt';
import {
  checkingTokenText,
  enterToken,
  notAToken,
  signInLabel,
  tokenFailure,
  tokenLabel,
  tokenPlaceholder,
} from './messages';

/**
 * Signing in with a pasted personal access token. It owns the token's field and its validation. While not `shown` it
 * draws nothing and keeps what was pasted, in memory only (adr-014 decision 16).
 */
export const TokenForm = ({
  attempt: { task, checkToken },
  shown,
  helper,
}: {
  readonly attempt: SignInAttempt;
  readonly shown: boolean;
  readonly helper?: string;
}) => {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<FailureMessage | undefined>(undefined);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  const clear = () => {
    setProblem(undefined);
    setFieldError(undefined);
  };
  useEffect(() => {
    if (shown) return;
    setProblem(undefined);
    setFieldError(undefined);
  }, [shown]);

  const signIn = async () => {
    if (task !== undefined) return;
    clear();
    const pasted = text.trim();
    if (pasted === '') return setFieldError(enterToken.what);
    // Refused here, before anything is sent (adr-014 decision 4).
    const token = accessTokenIn(pasted);
    if (Option.isNone(token)) return setProblem(notAToken);
    const failure = await checkToken(token.value);
    if (failure !== undefined) setProblem(tokenFailure(failure, DateTime.nowUnsafe()));
  };

  if (!shown) return null;
  return (
    <>
      <TextField
        label={tokenLabel}
        kind="token"
        value={text}
        onChangeText={(next) => {
          setText(next);
          clear();
        }}
        placeholder={tokenPlaceholder}
        helper={helper}
        error={fieldError}
        disableFullscreenUI
        returnKeyType="go"
        onSubmitEditing={signIn}
      />
      {problem === undefined ? null : (
        <Message kind="error" title={problem.what} body={problem.next} />
      )}
      <Button
        kind="primary"
        label={signInLabel}
        onPress={signIn}
        disabled={task !== undefined && task !== 'checking-token'}
        busy={task === 'checking-token'}
        taskText={checkingTokenText}
      />
    </>
  );
};
