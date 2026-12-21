import Constants from 'expo-constants';
import { router, Stack } from 'expo-router';
import { Linking, ScrollView, StyleSheet } from 'react-native';
import { Link } from '../design/link';
import { NavigationRow } from '../design/rows';
import { space } from '../design/space';
import { Text } from '../design/text';

const multicaUrl = 'https://github.com/multica-ai/multica';

/**
 * About: the installed release and selectrica's independence from Multica (adr-006 decision 7). Reachable before the
 * first connection and after a failed check; Settings extends it later.
 */
export default function About() {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'About' }} />
      <Text variant="heading">selectrica</Text>
      <Text>{`Version ${Constants.expoConfig?.version ?? 'unknown'}`}</Text>
      <Text>
        selectrica is an independent client built on Multica. It is not affiliated with or endorsed
        by Index Labs.
      </Text>
      <Link label="Multica on GitHub" onPress={() => void Linking.openURL(multicaUrl)} />
      {/* Written out, not imported, so the bundler drops these links from a release build without the flag. */}
      {__DEV__ || process.env.EXPO_PUBLIC_SHOW_DEV_ROUTES === '1' ? (
        <>
          <NavigationRow
            title="Server check (development)"
            onPress={() => router.push('/dev/server')}
          />
          <NavigationRow
            title="Workspaces (development)"
            onPress={() => router.push('/dev/workspaces')}
          />
          <NavigationRow
            title="Design system catalogue (development)"
            onPress={() => router.push('/dev/catalogue')}
          />
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
