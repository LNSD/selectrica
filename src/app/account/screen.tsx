import { useNavigation } from '@react-navigation/native';
import { StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { DetailRow, NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { ScreenScroll } from '../screen-scroll';
import { signingOutText, signOutLabel, signOutNotStarted } from '../sign-in/messages';
import { SignedIn } from '../signed-in';

/** The signed-in account on the active server, its server, and signing out. */
export default function Account() {
  const navigation = useNavigation();
  return (
    <SignedIn>
      {({ session, account, notice, signOut }) => (
        <ScreenScroll>
          {notice}
          <DetailRow label="Name" value={account.name} />
          <DetailRow label="Email" value={account.email} />
          {/* The row brings its own padding. */}
          <View style={styles.row}>
            <NavigationRow
              title="Server"
              below={session.url}
              onPress={() => navigation.navigate('Connection')}
            />
          </View>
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
        </ScreenScroll>
      )}
    </SignedIn>
  );
}

const styles = StyleSheet.create({ row: { marginHorizontal: -space[4] } });
