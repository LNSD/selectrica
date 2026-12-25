import { useAtomSet } from '@effect/atom-react';
import { openPrompt } from '../session';
import { SignedIn, type SignedInShown } from '../signed-in';
import { HomeView } from '../workspace/home-view';
import { tryWorkspacesAgain } from '../workspace/view';
import { AgentsSection } from './parts';
import { refreshAgents } from './view';

/**
 * The agents of the chosen workspace, opened from Home (prd-007, "Choose a workspace and read its agents"), under the
 * same bar. The saved copy shows at once, online or offline, and catches up in the background. The workspace list's own
 * date and failure are the picker's.
 */
export default function Agents() {
  return <SignedIn>{(shown) => <ChosenAgents {...shown} />}</SignedIn>;
}

const ChosenAgents = ({ notice, now }: SignedInShown) => {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadAgents = useAtomSet(refreshAgents);
  const prompt = useAtomSet(openPrompt);
  // Agents that never loaded are tried again with the workspace list behind the switcher.
  const onTryAgain = () => {
    refreshList();
    reloadAgents();
  };
  return (
    <HomeView notice={notice}>
      {({ id }) => (
        // The agents' date is the screen's only one; the list's own is on the picker.
        <AgentsSection
          workspace={id}
          now={now}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </HomeView>
  );
};
