import { useNavigation } from '@react-navigation/native';
import { Group } from '../../design/group';
import { Contrast, Info, Server } from '../../design/icons';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { spokenState } from '../../design/status-card';
import { aboutTitle, installedVersion } from '../about';
import { usePersonPicture } from '../account/picture';
import { appearanceSummary, appearanceTitle } from '../appearance/messages';
import { themesOf, useAppearance } from '../appearance/state';
import { hostOf } from '../connection/shown';
import { useConnectionStatus } from '../connection/view';
import { NothingYet } from '../launch-screen';
import { ScreenScroll } from '../screen-scroll';
import { SignedIn, type SignedInShown } from '../signed-in';
import { groupTitles, versionText } from './messages';

/**
 * A menu: one group per subject, and each row opens the screen that holds the rest. It does nothing itself, so signing
 * out is on Account. It draws what the phone holds and asks for nothing.
 */
export default function Settings() {
  return <SignedIn>{(shown) => <Menu {...shown} />}</SignedIn>;
}

const Menu = ({ session, account }: SignedInShown) => {
  const navigation = useNavigation();
  const picture = usePersonPicture(account.id);
  const status = useConnectionStatus();
  const appearance = useAppearance();
  if (status === undefined) return <NothingYet />;
  // The account's own fact: it stays so while the phone is offline, when the connection's word is another.
  const ended = session.status === 'signed-out' ? 'signed-out' : undefined;
  const host = hostOf(session.url);
  return (
    <ScreenScroll gap={space[6]}>
      <Group title={groupTitles.account}>
        <NavigationRow
          lead={{ person: account.name, image: picture }}
          title={account.name}
          below={account.email}
          state={ended}
          name={[
            groupTitles.account,
            account.name,
            account.email,
            ...(ended === undefined ? [] : [spokenState(ended)]),
          ].join(', ')}
          onPress={() => navigation.navigate('Account')}
        />
      </Group>
      <Group title={groupTitles.connection}>
        <NavigationRow
          lead={{ icon: Server }}
          title={host}
          state={status.state}
          name={[groupTitles.connection, host, spokenState(status.state)].join(', ')}
          onPress={() => navigation.navigate('Connection')}
        />
      </Group>
      <Group title={groupTitles.app}>
        <NavigationRow
          lead={{ icon: Contrast }}
          title={appearanceTitle}
          below={appearanceSummary(appearance.mode, themesOf(appearance))}
          onPress={() => navigation.navigate('Appearance')}
        />
        <NavigationRow
          lead={{ icon: Info }}
          title={aboutTitle}
          below={versionText(installedVersion)}
          onPress={() => navigation.navigate('About')}
        />
      </Group>
    </ScreenScroll>
  );
};
