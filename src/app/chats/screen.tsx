import { useAtomSet, useAtomValue } from '@effect/atom-react';
import type { StaticScreenProps } from '@react-navigation/native';
import type { WorkspaceId } from '../../client/workspaces';
import { PlaceHeading, PlacePage } from '../places/page';
import { usePullControl } from '../pull-control';
import { chatsTitle } from './messages';
import { ChatsSection, type OpenAtArchived, useFold, useOpenRow } from './parts';
import { useChatsState } from './state';
import { pullChats } from './view';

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

const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => (
  <PlaceHeading title={chatsTitle} state={useChatsState(workspace)} />
);
