import { useAtomSet } from '@effect/atom-react';
import type { StaticScreenProps } from '@react-navigation/native';
import { openPrompt } from '../session';
import { SignedIn, type SignedInShown } from '../signed-in';
import { WorkspaceScreen } from '../workspace/screen';
import { tryWorkspacesAgain } from '../workspace/view';
import { ComputersSection } from './parts';
import { refreshComputers } from './view';

/**
 * The computers that run the chosen workspace's agents, opened from Team home (prd-007, "See which computers are up").
 * It only reads: nothing here changes a runtime. With `at`, the list opens at the first computer that is offline.
 */
export default function Runtimes({
  route,
}: StaticScreenProps<{ readonly at?: 'offline' } | undefined>) {
  return (
    <SignedIn>
      {(shown) => <ChosenRuntimes {...shown} atOffline={route.params?.at === 'offline'} />}
    </SignedIn>
  );
}

const ChosenRuntimes = ({
  account,
  notice,
  now,
  atOffline,
}: SignedInShown & { readonly atOffline: boolean }) => {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadComputers = useAtomSet(refreshComputers);
  const prompt = useAtomSet(openPrompt);
  // Runtimes that never loaded are tried again with the workspace list behind the switcher, as the agents are.
  const onTryAgain = () => {
    refreshList();
    reloadComputers();
  };
  return (
    <WorkspaceScreen notice={notice}>
      {({ id }) => (
        <ComputersSection
          workspace={id}
          account={account.id}
          now={now}
          atOffline={atOffline}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </WorkspaceScreen>
  );
};
