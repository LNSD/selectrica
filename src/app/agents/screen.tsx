import { useAtomSet } from '@effect/atom-react';
import type { StaticScreenProps } from '@react-navigation/native';
import type { WorkspaceId } from '../../client/workspaces';
import { PlaceHeading, PlacePage } from '../places/page';
import { openPrompt } from '../session';
import { tryWorkspacesAgain } from '../workspace/view';
import { agentsTitle } from './messages';
import { AgentsSection, type OpenAtGroup } from './parts';
import { useAgentsState } from './state';
import { refreshAgents } from './view';

/**
 * The agents of the chosen workspace, a list with the bar (prd-007, "Choose a workspace and read its agents"). The
 * saved copy shows at once, online or offline, and catches up in the background. The workspace list's own date and
 * failure are the picker's. `group` is the one the list opens at; without one it stays where the person left it.
 */
export default function Agents({ route }: StaticScreenProps<OpenAtGroup | undefined>) {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadAgents = useAtomSet(refreshAgents);
  const prompt = useAtomSet(openPrompt);
  // Agents that never loaded are tried again with the workspace list behind the switcher.
  const onTryAgain = () => {
    refreshList();
    reloadAgents();
  };
  return (
    <PlacePage heading={({ id }) => <Heading workspace={id} />}>
      {({ id }, { now }) => (
        // The agents' date is the screen's only one; the list's own is on the picker.
        <AgentsSection
          workspace={id}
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
  <PlaceHeading title={agentsTitle} state={useAgentsState(workspace)} />
);
