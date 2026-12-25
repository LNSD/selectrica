import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { useToast } from '../../design/toast';
import type { SessionView } from '../../services/session';
import { tryAgainLabel } from '../request-state/messages';
import { forgetTokenWarning, sessionView, signOut } from '../session';
import {
  signedOutDone,
  signingOutText,
  signOutUnfinished,
  tokenMayWork,
} from '../sign-in/messages';

// How a sign-out is told where it ends: on Welcome while it runs or when something is left to do, and by a toast once
// it is done (prd-007, "Settings and updates").

/** A sign-out that the phone stopped, with the way to finish it. */
const UnfinishedSignOut = () => {
  const finish = useAtomSet(signOut, { mode: 'promiseExit' });
  const [busy, setBusy] = useState(false);
  const onTryAgain = async () => {
    setBusy(true);
    await finish();
    setBusy(false);
  };
  return (
    <Message
      kind="warning"
      title={signOutUnfinished.what}
      body={signOutUnfinished.next}
      actions={
        <Button
          kind="primary"
          label={tryAgainLabel}
          onPress={onTryAgain}
          busy={busy}
          taskText={signingOutText}
        />
      }
    />
  );
};

/** That a sign-out runs, in place of Welcome's word that nothing is sent: a withdrawal may be, and nothing moves for it. */
export const SignOutProgress = ({ stopped }: { readonly stopped: boolean }) =>
  stopped ? null : <Waiting mode="line" text={signingOutText} />;

/**
 * What Welcome says of the last sign-out when something is left to do: that the phone stopped it, or that its token may
 * still work. The warning stays, across restarts too, until the person dismisses it or chooses a server, as it says what to do.
 */
export const SignOutNotice = ({ session }: { readonly session: SessionView }) => {
  const dismiss = useAtomSet(forgetTokenWarning);
  if (session.status === 'signing-out') return session.stopped ? <UnfinishedSignOut /> : null;
  if (session.status !== 'none' || Option.isNone(session.tokenMayWork)) return null;
  const { what, next } = tokenMayWork(session.tokenMayWork.value);
  return <Message kind="warning" title={what} body={next} onDismiss={() => dismiss()} />;
};

/**
 * Raises the toast that says a sign-out ended. It belongs beside the navigator, since the screen that asked is gone by
 * then. Only a sign-out takes the server away, so that is what it watches. A warning on Welcome says it instead.
 */
export const SignedOutToast = () => {
  const view = useAtomValue(sessionView);
  const toast = useToast();
  const session = AsyncResult.isSuccess(view) ? view.value : undefined;
  const had = useRef(false);
  const onSession = useEffectEvent((now: SessionView) => {
    const ended = had.current && now.status === 'none';
    had.current = now.status !== 'none';
    if (ended && Option.isNone(now.tokenMayWork)) toast(signedOutDone);
  });
  useEffect(() => {
    if (session !== undefined) onSession(session);
  }, [session]);
  return null;
};
