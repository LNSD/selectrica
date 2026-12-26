import { useAtomSet } from '@effect/atom-react';
import type { StaticScreenProps } from '@react-navigation/native';
import { openPrompt } from '../session';
import { SignedIn, type SignedInShown } from '../signed-in';
import { HomeView } from '../workspace/home-view';
import { underTeamViews } from '../workspace/under';
import { tryWorkspacesAgain } from '../workspace/view';
import { AgentsSection } from './parts';
import type { Group } from './standing';
import { refreshAgents } from './view';

/**
 * The agents of the chosen workspace, opened from Team home (prd-007, "Choose a workspace and read its agents"), under the
 * same bar. The saved copy shows at once, online or offline, and catches up in the background. The workspace list's own
 * date and failure are the picker's. `group` is the one the list opens at, the top when absent.
 */
export default function Agents({
  route,
}: StaticScreenProps<{ readonly group?: Group } | undefined>) {
  return <SignedIn>{(shown) => <ChosenAgents {...shown} group={route.params?.group} />}</SignedIn>;
}

const ChosenAgents = ({
  notice,
  now,
  group,
}: SignedInShown & { readonly group: Group | undefined }) => {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadAgents = useAtomSet(refreshAgents);
  const prompt = useAtomSet(openPrompt);
  // Agents that never loaded are tried again with the workspace list behind the switcher.
  const onTryAgain = () => {
    refreshList();
    reloadAgents();
  };
  return (
    <HomeView under={underTeamViews} notice={notice}>
      {({ id }) => (
        // The agents' date is the screen's only one; the list's own is on the picker.
        <AgentsSection
          workspace={id}
          now={now}
          openAt={group}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </HomeView>
  );
};
