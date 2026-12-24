import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Exit } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useState } from 'react';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { FormPage } from '../form-page';
import { tryAgainLabel } from '../request-state/messages';
import { sessionView, signOut, useActiveUrl } from '../session';
import {
  otherServerLabel,
  signedOutDone,
  signingOutText,
  signOutUnfinished,
  tokenMayWork,
} from './messages';
import { CodePage, EmailPage } from './pages';

/**
 * A sign-out that the phone stopped, with the way to finish it. Signing in waits for it, so the previous account's sign-in
 * is gone before another is saved (adr-014 decision 11).
 */
const UnfinishedSignOut = ({ onFinished }: { readonly onFinished: () => void }) => {
  const finish = useAtomSet(signOut, { mode: 'promiseExit' });
  const [busy, setBusy] = useState(false);
  const onTryAgain = async () => {
    setBusy(true);
    const exit = await finish();
    setBusy(false);
    if (Exit.isSuccess(exit)) onFinished();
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

/**
 * The email page of signing in to the active server: the first one, as setup remembered it, or the one kept after
 * signing out. Signing in to another server to replace it is `SignInToReplacement`. Back returns to setup with the
 * choice as it was; after signing out, "Choose another server" opens setup. `signedOut` says that a sign-out just ended. That its token may still work
 * is the session's to say, so a restart says it too (adr-014 decision 11).
 */
export default function SignIn({
  route,
}: StaticScreenProps<{ readonly signedOut?: boolean } | undefined>) {
  const navigation = useNavigation();
  const view = useAtomValue(sessionView);
  const session = AsyncResult.isSuccess(view) ? view.value : undefined;
  const url = useActiveUrl();
  const otherServer = navigation.canGoBack() ? null : (
    <NavigationRow title={otherServerLabel} onPress={() => navigation.navigate('Setup')} />
  );
  // One still running is not shown: signing in waits for it, and nothing here says that it ended.
  if (session?.status === 'signing-out' && session.stopped)
    return (
      <FormPage>
        <UnfinishedSignOut onFinished={() => navigation.setParams({ signedOut: true })} />
        {otherServer}
      </FormPage>
    );
  const mayWork = session?.status === 'signed-out' && session.tokenMayWork;
  // Not `NothingYet`: with no server chosen, as from a link, this lasts.
  if (url === undefined) return null;
  return (
    <EmailPage
      // This screen stays mounted under setup: what was typed for one server is never offered to another.
      key={url}
      on={{ server: 'active', url }}
      before={
        mayWork ? (
          <Message kind="warning" title={tokenMayWork.what} body={tokenMayWork.next} />
        ) : route.params?.signedOut === true ? (
          <Message kind="notice" body={signedOutDone} />
        ) : null
      }
      after={otherServer}
    />
  );
}

/** Entering the emailed code for the active server. Back returns to its email. */
export function SignInCode() {
  const url = useActiveUrl();
  // As for the email: a code typed for one server is never offered to another, and having no server can last.
  return url === undefined ? null : <CodePage key={url} on={{ server: 'active', url }} />;
}
