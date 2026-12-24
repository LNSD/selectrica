import { useAtomSet } from '@effect/atom-react';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { useEffect } from 'react';
import { Waiting } from '../../design/busy';
import { Replace } from '../replace';
import { openPrompt } from '../session';
import { SignedIn, type SignedInShown } from '../signed-in';
import { loadingWorkspacesText } from '../workspace/messages';
import { WorkspacePage } from '../workspace/page';
import { tryWorkspacesAgain } from '../workspace/view';
import { AgentsSection } from './parts';
import { refreshAgents } from './view';

/**
 * The agents of the chosen workspace, opened from Home (prd-007, "Choose a workspace and read its agents"), under the
 * same bar. The saved copy shows at once, online or offline, and catches up in the background. The workspace list's own
 * date and failure are the picker's. A first workspace list still loading is waited for. With no workspace to show, Home
 * takes its place and says why.
 */
export default function Agents() {
  return <SignedIn>{(shown) => <ChosenAgents {...shown} />}</SignedIn>;
}

/** Puts Home under this screen when a link opened it with none open, so Back leads there. */
const useHomeUnder = () => {
  const navigation = useNavigation();
  useEffect(() => {
    const state = navigation.getState();
    if (state === undefined) return;
    const { index, routes } = state;
    const at = routes.findIndex(({ name }) => name === 'Agents');
    if (at === -1 || routes.some(({ name }) => name === 'Home')) return;
    const open = routes.map(({ name, key, params }) => ({ name, key, params }));
    navigation.dispatch(
      CommonActions.reset({
        index: index + 1,
        routes: [...open.slice(0, at), { name: 'Home' }, ...open.slice(at)],
      }),
    );
  }, [navigation]);
};

const ChosenAgents = ({ notice, now }: SignedInShown) => {
  useHomeUnder();
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadAgents = useAtomSet(refreshAgents);
  const prompt = useAtomSet(openPrompt);
  // Agents that never loaded are tried again with the workspace list behind the switcher.
  const onTryAgain = () => {
    refreshList();
    reloadAgents();
  };
  return (
    <WorkspacePage
      notice={notice}
      without={({ snapshot, refreshing }) =>
        Option.isNone(snapshot) && refreshing ? (
          <Waiting mode="area" text={loadingWorkspacesText} />
        ) : (
          <Replace to="Home" />
        )
      }
    >
      {({ id }) => (
        // The agents' date is the screen's only one; the list's own is on the picker.
        <AgentsSection
          workspace={id}
          now={now}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </WorkspacePage>
  );
};
