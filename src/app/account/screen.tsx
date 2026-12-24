import { ScrollView, StyleSheet } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { DetailRow } from '../../design/rows';
import { space } from '../../design/space';
import { signingOutText, signOutLabel, signOutNotStarted } from '../sign-in/messages';
import { SignedIn } from '../signed-in';

/** The signed-in account on the active server, its server, and signing out. */
export default function Account() {
  return (
    <SignedIn>
      {({ session, account, notice, signOut }) => (
        <ScrollView contentContainerStyle={styles.content}>
          {notice}
          <DetailRow label="Name" value={account.name} />
          <DetailRow label="Email" value={account.email} />
          <DetailRow label="Server" value={session.url} />
          {signOut.notStarted ? (
            <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
          ) : null}
          <Button
            kind="secondary"
            label={signOutLabel}
            onPress={signOut.onSignOut}
            busy={signOut.signingOut}
            taskText={signingOutText}
          />
        </ScrollView>
      )}
    </SignedIn>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
