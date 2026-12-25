import { useNavigation } from '@react-navigation/native';
import Constants from 'expo-constants';
import { Linking } from 'react-native';
import { Link } from '../design/link';
import { NavigationRow } from '../design/rows';
import { Text } from '../design/text';
import { catalogueIncluded } from './dev/catalogue';
import { ScreenScroll } from './screen-scroll';
import { versionText } from './settings/messages';

const multicaUrl = 'https://github.com/multica-ai/multica';

/** The words of every row that opens it. */
export const aboutTitle = 'About this app';

/** The version of the installed build. */
export const installedVersion = Constants.expoConfig?.version ?? 'unknown';

/**
 * About: the installed release and selectrica's independence from Multica (adr-006 decision 7). Reachable before the
 * first connection and after a failed check, from Welcome, and from Settings.
 */
export default function About() {
  const navigation = useNavigation();
  return (
    <ScreenScroll>
      <Text variant="heading">selectrica</Text>
      <Text>{versionText(installedVersion)}</Text>
      <Text>
        selectrica is an independent client built on Multica. It is not affiliated with or endorsed
        by Index Labs.
      </Text>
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
