import { useAtomRefresh, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Stack } from 'expo-router';
import { FlatList, RefreshControl, View } from 'react-native';
import { appRuntime } from '../../client/runtime';
import { isUnreadable, type UnreadableItem } from '../../client/tolerant';
import { readWorkspaces, type Workspace } from '../../client/workspaces';
import { Text } from '../../design/text';
import { unreadableItemText } from '../../request-state/messages';
import { isRefreshing, RequestView, useRefreshGate } from '../../request-state/request-view';

// Development-only proof of the workspace list through the client (adr-004 decision 28), in plain styling. The
// workspace selection feature's screen replaces it.

const workspaces = appRuntime.atom(readWorkspaces);

const Row = ({ item }: { readonly item: Workspace | UnreadableItem }) =>
  isUnreadable(item) ? (
    <Text style={{ paddingVertical: 12 }}>{unreadableItemText}</Text>
  ) : (
    <View style={{ paddingVertical: 12 }}>
      <Text>{item.name}</Text>
      {item.description ? <Text>{item.description}</Text> : null}
    </View>
  );

const Workspaces = () => {
  const result = useAtomValue(workspaces);
  const refresh = useAtomRefresh(workspaces);
  const gate = useRefreshGate(result, refresh);
  // The rows of the last success, kept beside a failed refresh (FR-062).
  const rows = Option.getOrElse(AsyncResult.value(result), () => []);
  return (
    <FlatList
      contentContainerStyle={{ padding: 16 }}
      data={rows}
      keyExtractor={(item, index) => (isUnreadable(item) ? `unreadable-${index}` : item.id)}
      renderItem={({ item }) => <Row item={item} />}
      refreshControl={
        <RefreshControl refreshing={isRefreshing(result)} onRefresh={gate.refreshUnlessWaiting} />
      }
      ListHeaderComponent={
        <>
          <Stack.Screen options={{ title: 'Workspaces' }} />
          {/* Until the sign-in feature lands, signing in again reads the list again. */}
          <RequestView
            result={result}
            gate={gate}
            onSignInAgain={refresh}
            isEmpty={(list) => list.length === 0}
          >
            {() => null}
          </RequestView>
        </>
      }
    />
  );
};

// A release build without EXPO_PUBLIC_SHOW_DEV_ROUTES=1 shows nothing here and sends no request.
// The gate is written out, not imported, so the bundler drops this screen from a release build without the flag.
export default function WorkspacesRoute() {
  return __DEV__ || process.env.EXPO_PUBLIC_SHOW_DEV_ROUTES === '1' ? <Workspaces /> : null;
}
