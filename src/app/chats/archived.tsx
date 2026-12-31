import { useAtomSet, useAtomValue } from '@effect/atom-react';
import type { ReactNode } from 'react';
import { usePullControl } from '../pull-control';
import { SignedIn } from '../signed-in';
import { WorkspaceScreen } from '../workspace/screen';
import { ArchivedSection, useOpenRow } from './parts';
import { pullChats } from './view';

/** The conversations the person put away, to read, bring back or delete. Chats leads here once there is one. */
export default function ArchivedChats() {
  return <SignedIn>{({ notice }) => <Archived notice={notice} />}</SignedIn>;
}

const Archived = ({ notice }: { readonly notice: ReactNode }) => {
  const pull = useAtomSet(pullChats);
  const { waiting } = useAtomValue(pullChats);
  const refreshControl = usePullControl({ refreshing: waiting, onRefresh: () => pull() });
  const openRow = useOpenRow();
  return (
    <WorkspaceScreen
      notice={notice}
      refreshControl={refreshControl}
      onScrollBeginDrag={() => openRow.set(undefined)}
    >
      {({ id }) => <ArchivedSection workspace={id} openRow={openRow} />}
    </WorkspaceScreen>
  );
};
