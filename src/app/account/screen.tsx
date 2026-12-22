import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { ScrollView, StyleSheet } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { DetailRow } from '../../design/rows';
import { space } from '../../design/space';
import { Replace } from '../replace';
import { signInAgainLabel } from '../request-state/messages';
import { openPrompt, sessionView } from '../session';
import {
  signedOutNotice,
  signingOutText,
  signOutLabel,
  unreadableNotice,
} from '../sign-in/messages';
import { useSignOut } from './sign-out';

/** The signed-in account on the active server, its server, and signing out. */
export default function Account() {
  const view = useAtomValue(sessionView);
  const prompt = useAtomSet(openPrompt);
  const { signingOut, onSignOut } = useSignOut();

  if (!AsyncResult.isSuccess(view)) return null;
  const session = view.value;
  if (session.status === 'none') return <Replace to="Setup" />;
  const account = session.status === 'signed-in' ? Option.some(session.account) : session.account;
  if (Option.isNone(account)) return signingOut ? null : <Replace to="SignIn" />;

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
