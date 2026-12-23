import { useAtomSet } from '@effect/atom-react';
import { Effect, Exit, Option, Redacted, Schema } from 'effect';
import { useState } from 'react';
import { readAccountWith } from '../../client/account';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';
import { appRuntime } from '../../runtime/runtime';
import type { SignInServer } from '../../services/session';
import type { FailureMessage } from '../request-state/messages';
import { completeWith, type Ending, failureIn } from './completion';
import {
  checkingTokenText,
  enterToken,
  notAToken,
  signInLabel,
  tokenFailure,
  tokenIntro,
  tokenLabel,
  useEmailLabel,
} from './messages';

/** A personal access token: every one starts with `mul_` (adr-014 decision 4). */
const AccessToken = Schema.String.check(Schema.isStartingWith('mul_')).pipe(
  Schema.brand('AccessToken'),
);
const accessToken = Schema.decodeUnknownOption(AccessToken);

const checkToken = appRuntime.fn(
  ({ on, token }: { readonly on: SignInServer; readonly token: typeof AccessToken.Type }) => {
    const secret = Redacted.make<string>(token);
    // Checked against the account before it is saved (adr-014 decision 4).
    return completeWith(on, (server) =>
      Effect.map(readAccountWith({ secret, server }), (account) => ({
        secret,
        kind: 'token' as const,
        account,
      })),
    ).pipe(Effect.withSpan('sign-in.check-token'));
  },
);

/**
 * Signing in with a pasted personal access token. It owns the token's field, its validation and its check. While not
 * `shown` it draws nothing and keeps what was pasted, in memory only (adr-014 decision 16).
 */
export const TokenMethod = ({
  on,
  shown,
  busy,
  onBusy,
  onAccepted,
  onUseEmail,
}: {
  readonly on: SignInServer;
  readonly shown: boolean;
  /** Whether either method has a request running: nothing else is sent until it ends. */
  readonly busy: boolean;
  readonly onBusy: (busy: boolean) => void;
  readonly onAccepted: (ending: Ending) => void;
  readonly onUseEmail: () => void;
}) => {
  const check = useAtomSet(checkToken, { mode: 'promiseExit' });
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<FailureMessage | undefined>(undefined);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  const clear = () => {
    setProblem(undefined);
    setFieldError(undefined);
  };

  const signIn = async () => {
    if (busy) return;
    clear();
    const pasted = text.trim();
    if (pasted === '') return setFieldError(enterToken.what);
    // Refused here, before anything is sent (adr-014 decision 4).
    const token = accessToken(pasted);
    if (Option.isNone(token)) return setProblem(notAToken);
    onBusy(true);
    const exit = await check({ on, token: token.value });
    onBusy(false);
    if (Exit.isSuccess(exit)) return onAccepted(exit.value);
    const failure = failureIn(exit);
    if (Option.isSome(failure)) setProblem(tokenFailure(failure.value));
  };

  if (!shown) return null;
  return (
    <>
      <Text>{tokenIntro}</Text>
      <TextField
        label={tokenLabel}
        kind="token"
        value={text}
        onChangeText={(next) => {
          setText(next);
          clear();
        }}
        error={fieldError}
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
        busy={busy}
        taskText={checkingTokenText}
      />
      <NavigationRow
        title={useEmailLabel}
        onPress={() => {
          clear();
          onUseEmail();
        }}
      />
    </>
  );
};
