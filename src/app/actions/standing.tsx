import { useAtomSet } from '@effect/atom-react';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import type { Standing } from '../../services/action';
import { signInAgainLabel } from '../request-state/messages';
import { Action } from '../request-state/request-view';
import { openPrompt } from '../session';
import { failedText, sendAgainLabel, wasSavedLabel } from './messages';

/** The button that starts an action. It says that the action runs, wherever it was started from. */
export const ActionButton = ({
  label,
  runningText,
  isRunning,
  onPress,
}: {
  readonly label: string;
  /** The words while it runs, such as "Renaming". */
  readonly runningText: string;
  readonly isRunning: boolean;
  readonly onPress: () => void;
}) => (
  <Button kind="primary" label={label} onPress={onPress} busy={isRunning} taskText={runningText} />
);

/**
 * How an action ended when it was not saved, on the screen that holds what was entered, beside its `ActionButton`, which
 * tries again. Before a change is sent that may be a second one, it asks the person to look for the first.
 */
export const ActionStanding = ({
  standing,
  look,
  onSendAgain,
  onSaved,
}: {
  readonly standing: Standing;
  /** Where the person can look for what may have been saved, unless this screen shows it. */
  readonly look?: { readonly label: string; readonly onPress: () => void };
  readonly onSendAgain: () => void;
  readonly onSaved: () => void;
}) => {
  const signIn = useAtomSet(openPrompt);
  if (standing.is !== 'refused' && standing.is !== 'unknown') return null;
  const { what, next } = failedText(standing);
  const signInAgain =
    standing.failure.nextStep === 'sign-in-again' ? (
      <Action label={signInAgainLabel} onPress={() => signIn()} />
    ) : null;
  return (
    <Message
      kind={standing.is === 'unknown' ? 'warning' : 'error'}
      title={what}
      body={next}
      actions={
        standing.is === 'unknown' ? (
          <>
            {signInAgain}
            {look === undefined ? null : <Action {...look} />}
            <Action label={wasSavedLabel} onPress={onSaved} />
            {standing.mustCheck ? <Action label={sendAgainLabel} onPress={onSendAgain} /> : null}
          </>
        ) : (
          (signInAgain ?? undefined)
        )
      }
    />
  );
};
