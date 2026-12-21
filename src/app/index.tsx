import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { space } from '../design/space';
import { Text } from '../design/text';

export default function Home() {
  return (
    <View style={styles.container}>
      <Text variant="title">selectrica</Text>
      {__DEV__ ? (
        <Link href="/dev/server">
          <Text variant="label">Server check (development)</Text>
        </Link>
      ) : null}
      {__DEV__ ? (
        <Link href="/dev/workspaces">
          <Text variant="label">Workspaces (development)</Text>
        </Link>
      ) : null}
      {__DEV__ ? (
        <Link href="/dev/catalogue">
          <Text variant="label">Design system catalogue (development)</Text>
        </Link>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
  },
});
