import { useNavigation } from '@react-navigation/native';
import Constants from 'expo-constants';
import { Linking, ScrollView, StyleSheet } from 'react-native';
import { Link } from '../design/link';
import { NavigationRow } from '../design/rows';
import { space } from '../design/space';
import { Text } from '../design/text';
import { catalogueIncluded } from './dev/catalogue';

const multicaUrl = 'https://github.com/multica-ai/multica';

/**
 * About: the installed release and selectrica's independence from Multica (adr-006 decision 7). Reachable before the
 * first connection and after a failed check; Settings extends it later.
 */
export default function About() {
  const navigation = useNavigation();
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text variant="heading">selectrica</Text>
      <Text>{`Version ${Constants.expoConfig?.version ?? 'unknown'}`}</Text>
      <Text>
        selectrica is an independent client built on Multica. It is not affiliated with or endorsed
        by Index Labs.
      </Text>
      <Link label="Multica on GitHub" onPress={() => void Linking.openURL(multicaUrl)} />
      {__DEV__ ? (
        <>
          <NavigationRow
            title="Server check (development)"
            onPress={() => navigation.navigate('ServerCheck')}
          />
          <NavigationRow
            title="Workspaces (development)"
            onPress={() => navigation.navigate('Workspaces')}
          />
        </>
      ) : null}
      {catalogueIncluded() ? (
        <NavigationRow
          title="Design system catalogue (test builds)"
          onPress={() => navigation.navigate('Catalogue')}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
