import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { ScrollView, StyleSheet } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { DetailRow } from '../../design/rows';
import { space } from '../../design/space';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { signInAgainLabel } from '../request-state/messages';
import { openPrompt, sessionView } from '../session';
import {
  signedOutNotice,
  signingOutText,
  signOutLabel,
  signOutNotStarted,
  unreadableNotice,
} from '../sign-in/messages';
import { useSignOut } from './sign-out';
import { SigningOutOrGone } from './signing-out';

/** The signed-in account on the active server, its server, and signing out. */
export default function Account() {
  const view = useAtomValue(sessionView);
  const prompt = useAtomSet(openPrompt);
  const { signingOut, notStarted, onSignOut } = useSignOut();

  if (!AsyncResult.isSuccess(view)) return <NothingYet />;
  const session = view.value;
  if (session.status === 'none') return <Replace to="Setup" />;
  if (session.status === 'signing-out') return <SigningOutOrGone signingOut={signingOut} />;
  const account = session.status === 'signed-in' ? Option.some(session.account) : session.account;
  if (Option.isNone(account)) return <SigningOutOrGone signingOut={signingOut} />;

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
      {notStarted ? (
        <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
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
