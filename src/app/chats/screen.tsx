import { useAtomSet, useAtomValue } from '@effect/atom-react';
import type { WorkspaceId } from '../../client/workspaces';
import { PlaceHeading, PlacePage } from '../places/page';
import { usePullControl } from '../pull-control';
import { chatsTitle } from './messages';
import { ChatsSection } from './parts';
import { useChatsState } from './state';
import { pullChats } from './view';

/** The person's conversations with agents in the chosen workspace, the place the app opens on. */
export default function Chats() {
  const pull = useAtomSet(pullChats);
  const { waiting } = useAtomValue(pullChats);
  const refreshControl = usePullControl({ refreshing: waiting, onRefresh: () => pull() });
  return (
    <PlacePage heading={({ id }) => <Heading workspace={id} />} refreshControl={refreshControl}>
      {({ id }) => <ChatsSection workspace={id} />}
    </PlacePage>
  );
}

const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => (
  <PlaceHeading title={chatsTitle} state={useChatsState(workspace)} />
);
