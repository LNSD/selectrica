import { useNavigation } from '@react-navigation/native';
import Constants from 'expo-constants';
import { Linking } from 'react-native';
import { Link } from '../design/link';
import { DetailRow, NavigationRow } from '../design/rows';
import { Text } from '../design/text';
import { catalogueIncluded } from './dev/catalogue-gate';
import { ScreenScroll } from './screen-scroll';

const releasesUrl = 'https://github.com/LNSD/selectrica/releases';
const multicaUrl = 'https://github.com/multica-ai/multica';

/** Its title, and the words of every row that opens it. */
export const aboutTitle = 'About this app';

/** The version of the installed build. */
export const installedVersion = Constants.expoConfig?.version ?? 'unknown';

/**
 * About: the installed release and the app's independence from Multica (adr-006 decision 7). It needs no server, account
 * or network, so it reads the same from Welcome and from Settings.
 */
export default function About() {
  const navigation = useNavigation();
  return (
    <ScreenScroll>
      <DetailRow label="Version" value={installedVersion} />
      <Text>
        This app is an independent client for Multica. It is not affiliated with or endorsed by
        Index Labs.
      </Text>
      <Link label="Releases of this app" onPress={() => void Linking.openURL(releasesUrl)} />
      <Link label="Multica on GitHub" onPress={() => void Linking.openURL(multicaUrl)} />
      {catalogueIncluded() ? (
        <NavigationRow
          title="Design system catalogue (test builds)"
          onPress={() => navigation.navigate('Catalogue')}
        />
      ) : null}
    </ScreenScroll>
  );
}
