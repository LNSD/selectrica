import { useAtomSet } from '@effect/atom-react';
import type { StaticScreenProps } from '@react-navigation/native';
import type { WorkspaceId } from '../../client/workspaces';
import { PlaceHeading, PlacePage } from '../places/page';
import { openPrompt } from '../session';
import { tryWorkspacesAgain } from '../workspace/view';
import { runtimesTitle } from './messages';
import { ComputersSection, type OpenAtOffline } from './parts';
import { useRuntimesState } from './state';
import { refreshComputers } from './view';

/**
 * The computers that run the chosen workspace's agents, a list with the bar (prd-007, "See which computers are up").
 * It only reads: nothing here changes a runtime. With `at`, the list opens at the first computer that is offline.
 */
export default function Runtimes({ route }: StaticScreenProps<OpenAtOffline | undefined>) {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadComputers = useAtomSet(refreshComputers);
  const prompt = useAtomSet(openPrompt);
  // Runtimes that never loaded are tried again with the workspace list behind the switcher, as the agents are.
  const onTryAgain = () => {
    refreshList();
    reloadComputers();
  };
  return (
    <PlacePage heading={({ id }) => <Heading workspace={id} />}>
      {({ id }, { account, now }) => (
        <ComputersSection
          workspace={id}
          account={account.id}
          now={now}
          openAt={route.params}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </PlacePage>
  );
}

const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => (
  <PlaceHeading title={runtimesTitle} state={useRuntimesState(workspace)} />
);
