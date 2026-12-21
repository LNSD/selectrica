import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Exit, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';
import { Button } from '../design/button';
import { Message } from '../design/message';
import { DetailRow, NavigationRow } from '../design/rows';
import { space } from '../design/space';
import { signInAgainLabel } from '../request-state/messages';
import {
  cancelLabel,
  confirmSignOutBody,
  confirmSignOutTitle,
  signedOutNotice,
  signingOutText,
  signOutLabel,
  unreadableNotice,
} from '../sign-in/messages';
import type { Withdrawal } from '../sign-in/session';
import { openPrompt, sessionView, signOut } from '../sign-in/view';
import { Replace } from './replace';

/** Asks before signing out; it removes the account's data from the phone (prd-007, "Settings and updates"). */
const confirmSignOut = (onConfirm: () => void) =>
  Alert.alert(confirmSignOutTitle, confirmSignOutBody, [
    { text: cancelLabel, style: 'cancel' },
    { text: signOutLabel, style: 'destructive', onPress: onConfirm },
  ]);

/**
 * The signed-in account on the active server, and signing out. Workspace selection (SEL-105) takes this place, and
 * Settings (SEL-127) takes over signing out.
 */
export default function Account() {
  const navigation = useNavigation();
  const view = useAtomValue(sessionView);
  const prompt = useAtomSet(openPrompt);
  const leave = useAtomSet(signOut, { mode: 'promiseExit' });
  const [signingOut, setSigningOut] = useState(false);

  if (!AsyncResult.isSuccess(view)) return null;
  const session = view.value;
  if (session.status === 'none') return <Replace to="Setup" />;
  const account = session.status === 'signed-in' ? Option.some(session.account) : session.account;
  if (Option.isNone(account)) return signingOut ? null : <Replace to="SignIn" />;

  const onSignOut = () =>
    confirmSignOut(async () => {
      setSigningOut(true);
      const exit = await leave();
      const withdrawal: Withdrawal = Exit.isSuccess(exit) ? exit.value : 'unconfirmed';
      // Signed out, sign-in is all that is left, with "Choose another server" under it.
      navigation.reset({ index: 0, routes: [{ name: 'SignIn', params: { withdrawal } }] });
    });

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {session.status === 'signed-out' ? (
        <Message
          kind="warning"
          title={signedOutNotice.what}
          body={signedOutNotice.next}
          actions={<Button kind="secondary" label={signInAgainLabel} onPress={() => prompt()} />}
        />
      ) : session.unreadable ? (
        <Message kind="warning" title={unreadableNotice.what} body={unreadableNotice.next} />
      ) : null}
      <DetailRow label="Name" value={account.value.name} />
      <DetailRow label="Email" value={account.value.email} />
      <DetailRow label="Server" value={session.url} />
      {__DEV__ ? (
        <NavigationRow title="Workspaces" onPress={() => navigation.navigate('Workspaces')} />
      ) : null}
      <Button
        kind="secondary"
        label={signOutLabel}
        onPress={onSignOut}
        busy={signingOut}
        taskText={signingOutText}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
