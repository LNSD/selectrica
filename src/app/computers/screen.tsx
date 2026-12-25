import { useAtomSet } from '@effect/atom-react';
import { openPrompt } from '../session';
import { SignedIn, type SignedInShown } from '../signed-in';
import { HomeView } from '../workspace/home-view';
import { tryWorkspacesAgain } from '../workspace/view';
import { ComputersSection } from './parts';
import { refreshComputers } from './view';

/**
 * The computers that run the chosen workspace's agents, opened from Home (prd-007, "See which computers are up"), under
 * the same bar. It only reads: nothing here changes a runtime.
 */
export default function Runtimes() {
  return <SignedIn>{(shown) => <ChosenRuntimes {...shown} />}</SignedIn>;
}

const ChosenRuntimes = ({ account, notice, now }: SignedInShown) => {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadComputers = useAtomSet(refreshComputers);
  const prompt = useAtomSet(openPrompt);
  // Runtimes that never loaded are tried again with the workspace list behind the switcher, as the agents are.
  const onTryAgain = () => {
    refreshList();
    reloadComputers();
  };
  return (
    <HomeView notice={notice}>
      {({ id }) => (
        <ComputersSection
          workspace={id}
          account={account.id}
          now={now}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </HomeView>
  );
};
