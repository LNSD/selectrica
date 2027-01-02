import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { FilterButton, SearchButton } from '../../design/icon-button';
import { PlaceHeading, PlacePage } from '../places/page';
import { usePullControl } from '../pull-control';
import { useChatFilter, useSetChatFilter } from './filter-state';
import { chatsTitle } from './messages';
import { isOn } from './narrowing';
import { ChatsSection, type OpenAtArchived, useFold, useOpenRow } from './parts';
import { useChatsState } from './state';
import { pullChats, useChatsOf } from './view';

/**
 * The person's conversations with agents in the chosen workspace, the place the app opens on. `at` opens the fold of the
 * archived ones and goes to it; without it both stay as the person left them.
 */
export default function Chats({ route }: StaticScreenProps<OpenAtArchived | undefined>) {
  const pull = useAtomSet(pullChats);
  const { waiting } = useAtomValue(pullChats);
  const refreshControl = usePullControl({ refreshing: waiting, onRefresh: () => pull() });
  const openRow = useOpenRow();
  const fold = useFold(route.params);
  const { clear } = useSetChatFilter();
  // A filter could leave out the archived ones that were asked for.
  const { params } = route;
  useEffect(() => {
    if (params?.at === 'archived') clear();
  }, [params, clear]);
  return (
    <PlacePage
      heading={({ id }) => <Heading workspace={id} />}
      refreshControl={refreshControl}
      onScrollBeginDrag={() => openRow.set(undefined)}
    >
      {({ id }) => <ChatsSection workspace={id} openRow={openRow} fold={fold} />}
    </PlacePage>
  );
}

/** The title, with what finds a conversation beside it once there are any. */
const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => {
  const navigation = useNavigation();
  const { ready, refused, copy } = useChatsOf(workspace);
  const filter = useChatFilter(ready);
  const hasChats = !refused && copy !== undefined && copy.chats.length > 0;
  return (
    <View style={styles.heading}>
      <View style={styles.words}>
        <PlaceHeading title={chatsTitle} state={useChatsState(workspace)} />
      </View>
      {hasChats ? (
        <>
          <SearchButton onPress={() => navigation.navigate('SearchChats')} />
          <FilterButton isOn={isOn(filter)} onPress={() => navigation.navigate('FilterChats')} />
        </>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center' },
  words: { flex: 1 },
});
