import type { WorkspaceId } from '../../client/workspaces';
import { NothingYet } from '../launch-screen';
import { PlaceHeading, PlacePage } from '../places/page';
import { teamTitle } from './messages';
import { Summary } from './parts';
import { useTeamState } from './state';
import { useTeam } from './view';

/**
 * Team, one of the app's places (prd-007, "Choose a workspace and read its agents"): who needs a person and what is going
 * on. It shows what the lists of agents and runtimes hold and asks for nothing.
 */
export default function Team() {
  return (
    <PlacePage heading={({ id }) => <Heading workspace={id} />}>
      {({ id }, { now }) => <Content workspace={id} now={now} />}
    </PlacePage>
  );
}

const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => (
  <PlaceHeading title={teamTitle} state={useTeamState(workspace)} />
);

const Content = ({ workspace, now }: { readonly workspace: WorkspaceId; readonly now: number }) => {
  const view = useTeam(workspace);
  // The launch screen waits for the agents alone, so the app opens no later for the rest.
  if (!view.isRead) return view.agents === undefined ? <NothingYet /> : null;
  return <Summary view={view} now={now} />;
};
