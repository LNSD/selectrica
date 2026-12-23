import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useIsFocused } from '@react-navigation/native';
import { Exit } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { appRuntime } from '../../runtime/runtime';
import type { SignInServer } from '../../services/session';
import { tryAgainLabel } from '../request-state/messages';
import { sessionView } from '../session';
import { type Ending, endingOf, type FormServer } from './completion';
import { EmailCodeMethod } from './email-code';
import { savingSignInText, signInNotSaved, startOverLabel } from './messages';
import { TokenMethod } from './token';

type NotSaved = Extract<Ending, { kind: 'not-saved' }>;

const saveAgain = appRuntime.fn(({ retry }: NotSaved) => endingOf(retry));

/**
 * Signing in with an emailed code or a pasted personal access token (prd-007, "Connect and sign in"). It owns which
 * method is shown, that one request runs at a time, and what follows a completed sign-in; each method owns its
 * fields, checks and errors. Both stay mounted, so what was entered in one survives a look at the other.
 * What is entered goes to the server `on`, and to no other. `onSignedIn` runs once the sign-in is saved
 * and the form's screen is in front: under another screen it waits for the person to return, and after they left the
 * form it never runs, so a late reply moves nobody.
 */
export const SignInForm = ({
  on,
  onSignedIn,
}: {
  readonly on: SignInServer;
  readonly onSignedIn: () => void;
}) => {
  const view = useAtomValue(sessionView);
  const activeUrl =
    AsyncResult.isSuccess(view) && view.value.status !== 'none' ? view.value.url : undefined;
  const url = on === 'active' ? activeUrl : on.environment.url;
  // The active server can change under an open form: what was typed for one server is never offered to another.
  return <ServerForm key={url} form={{ on, url }} onSignedIn={onSignedIn} />;
};

/** The form for one server, which `SignInForm` replaces with an empty one when that server changes. */
const ServerForm = ({
  form,
  onSignedIn,
}: {
  readonly form: FormServer;
  readonly onSignedIn: () => void;
}) => {
  const [method, setMethod] = useState<'email-code' | 'token'>('email-code');
  // One for both methods: a request left running in the hidden one must not end after another sign-in and replace it.
  const [busy, setBusy] = useState(false);
  // A sign-in the server accepted and the phone did not save. It is saved again as it is: a code works only once.
  const [notSaved, setNotSaved] = useState<NotSaved | undefined>(undefined);
  const save = useAtomSet(saveAgain, { mode: 'promiseExit' });

  const [signedIn, setSignedIn] = useState(false);
  const focused = useIsFocused();
  // Through a ref: callers pass a new function on every render, which as a dependency would navigate again each time.
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  useEffect(() => {
    if (signedIn && focused) onSignedInRef.current();
  }, [signedIn, focused]);

  // A reply for a server that is no longer active saved nothing, so nothing follows it (adr-014 decision 14).
  const finish = (ending: Ending) => {
    setNotSaved(ending.kind === 'not-saved' ? ending : undefined);
    if (ending.kind === 'signed-in') setSignedIn(true);
  };

  const onSaveAgain = async (unsaved: NotSaved) => {
    if (busy) return;
    setBusy(true);
    const exit = await save(unsaved);
    setBusy(false);
    if (Exit.isSuccess(exit)) finish(exit.value);
  };

  return (
    <View style={styles.form}>
      {notSaved === undefined ? null : (
        <Message
          kind="error"
          title={signInNotSaved.what}
          body={signInNotSaved.next}
          actions={
            <>
              <Button
                kind="primary"
                label={tryAgainLabel}
                onPress={() => onSaveAgain(notSaved)}
                busy={busy}
                taskText={savingSignInText}
              />
              <Button
                kind="secondary"
                label={startOverLabel}
                onPress={() => setNotSaved(undefined)}
                disabled={busy}
              />
            </>
          }
        />
      )}
      <EmailCodeMethod
        form={form}
        shown={notSaved === undefined && method === 'email-code'}
        busy={busy}
        onBusy={setBusy}
        onAccepted={finish}
        onUseToken={() => setMethod('token')}
      />
      <TokenMethod
        form={form}
        shown={notSaved === undefined && method === 'token'}
        busy={busy}
        onBusy={setBusy}
        onAccepted={finish}
        onUseEmail={() => setMethod('email-code')}
      />
    </View>
  );
};

const styles = StyleSheet.create({ form: { gap: space[4] } });
