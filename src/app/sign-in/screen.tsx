import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Exit } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { tryAgainLabel } from '../request-state/messages';
import { sessionView, signOut } from '../session';
import { notEncryptedText } from '../setup/messages';
import { SignInForm } from './form';
import {
  otherServerLabel,
  signedOutDone,
  signInTo,
  signingOutText,
  signOutUnfinished,
  tokenMayWork,
} from './messages';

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
 * Signing in to the server setup remembered, or the one kept after signing out. Back returns to setup with the
 * choice as it was; after signing out, "Choose another server" opens setup. `signedOut` says that a
 * sign-out just ended. That its token may still work is the session's to say, so a restart says it too (adr-014
 * decision 11).
 */
export default function SignIn({
  route,
}: StaticScreenProps<{ readonly signedOut?: boolean } | undefined>) {
  const navigation = useNavigation();
  const view = useAtomValue(sessionView);
  const session = AsyncResult.isSuccess(view) ? view.value : undefined;
  const url = session === undefined || session.status === 'none' ? undefined : session.url;
  const otherServer = navigation.canGoBack() ? null : (
    <NavigationRow title={otherServerLabel} onPress={() => navigation.navigate('Setup')} />
  );
  // One still running is not shown: signing in waits for it, and nothing here says that it ended.
  if (session?.status === 'signing-out' && session.stopped)
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <UnfinishedSignOut onFinished={() => navigation.setParams({ signedOut: true })} />
        {otherServer}
      </ScrollView>
    );
  const mayWork = session?.status === 'signed-out' && session.tokenMayWork;
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {url === undefined ? null : (
        <>
          {mayWork ? (
            <Message kind="warning" title={tokenMayWork.what} body={tokenMayWork.next} />
          ) : route.params?.signedOut === true ? (
            <Message kind="notice" body={signedOutDone} />
          ) : null}
          <Text variant="heading">{signInTo(url)}</Text>
          {url.startsWith('http:') ? (
            <Message kind="warning" title={notEncryptedText.title} body={notEncryptedText.body} />
          ) : null}
          <SignInForm
            // This screen stays mounted under setup: what was typed for one server is never offered to another.
            key={url}
            // Signed in, nothing before it applies: Back from the account never returns to setup or a blank start.
            onSignedIn={() => navigation.reset({ index: 0, routes: [{ name: 'Workspace' }] })}
          />
          {otherServer}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
