import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

export default function Home() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>selectrica</Text>
      {__DEV__ ? (
        <Link href="/dev/server">
          <Text>Server check (development)</Text>
        </Link>
      ) : null}
      {__DEV__ ? (
        <Link href="/dev/workspaces">
          <Text>Workspaces (development)</Text>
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
    gap: 16,
  },
  title: {
    fontSize: 24,
  },
});
