import { useAtomRefresh, useAtomSet, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { FlatList, RefreshControl, View } from 'react-native';
import { isUnreadable, type UnreadableItem } from '../../client/tolerant';
import { readWorkspaces, type Workspace } from '../../client/workspaces';
import { Text } from '../../design/text';
import { unreadableItemText } from '../../request-state/messages';
import { isRefreshing, RequestView, useRefreshGate } from '../../request-state/request-view';
import { appRuntime } from '../../runtime/runtime';
import { openPrompt } from '../../sign-in/view';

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
  const prompt = useAtomSet(openPrompt);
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
          <RequestView
            result={result}
            gate={gate}
            onSignInAgain={() => prompt()}
            isEmpty={(list) => list.length === 0}
          >
            {() => null}
          </RequestView>
        </>
      }
    />
  );
};

export default Workspaces;
