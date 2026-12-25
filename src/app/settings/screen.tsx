import { useNavigation } from '@react-navigation/native';
import { ConnectionCard } from '../../design/connection-card';
import { Group } from '../../design/group';
import { Info } from '../../design/icons';
import { Message } from '../../design/message';
import { ExitRow, NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { aboutTitle, installedVersion } from '../about';
import { hostOf } from '../connection/shown';
import { useConnectionStatus } from '../connection-status';
import { NothingYet } from '../launch-screen';
import { ScreenScroll } from '../screen-scroll';
import { signingOutText, signOutLabel, signOutNotStarted } from '../sign-in/messages';
import { SignedIn, type SignedInShown } from '../signed-in';
import { connectionTitle, thisAppTitle } from './messages';

/**
 * Who is signed in, on which server and whether it works, the installed release, and signing out. The connection bar
 * holds the step that helps when the card's status is a problem.
 */
export default function Settings() {
  return <SignedIn>{(shown) => <Shown {...shown} />}</SignedIn>;
}

const Shown = ({ session, account, signOut }: SignedInShown) => {
  const navigation = useNavigation();
  const status = useConnectionStatus();
  if (status === undefined) return <NothingYet />;
  return (
    <ScreenScroll gap={space[6]}>
      <Group title={connectionTitle}>
        <ConnectionCard
          label={connectionTitle}
          name={account.name}
          email={account.email}
          host={hostOf(session.url)}
          state={status.state}
          onPress={() => navigation.navigate('Connection')}
        />
      </Group>
      <Group title={thisAppTitle}>
        <NavigationRow
          icon={Info}
          title={aboutTitle}
          below={`Version ${installedVersion}`}
          onPress={() => navigation.navigate('About')}
        />
      </Group>
      {signOut.notStarted ? (
        <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
      ) : null}
      <Group>
        <ExitRow
          label={signOutLabel}
          onPress={signOut.onSignOut}
          busy={signOut.signingOut}
          taskText={signingOutText}
        />
      </Group>
    </ScreenScroll>
  );
};
