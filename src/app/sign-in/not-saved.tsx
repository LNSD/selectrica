import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { tryAgainLabel } from '../request-state/messages';
import type { SignInAttempt } from './attempt';
import { savingSignInText, signInNotSaved, startOverLabel } from './messages';

/** In place of the form: the server accepted the sign-in and the phone did not save it. */
export const NotSavedMessage = ({
  attempt: { notSaved, task, saveAgain, startOver },
}: {
  readonly attempt: SignInAttempt;
}) =>
  notSaved === undefined ? null : (
    <Message
      kind="error"
      title={signInNotSaved.what}
      body={signInNotSaved.next}
      actions={
        <>
          <Button
            kind="primary"
            label={tryAgainLabel}
            onPress={() => saveAgain(notSaved)}
            busy={task !== undefined}
            taskText={savingSignInText}
          />
          <Button
            kind="secondary"
            label={startOverLabel}
            onPress={startOver}
            disabled={task !== undefined}
          />
        </>
      }
    />
  );
