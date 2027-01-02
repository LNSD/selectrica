import { useAtomSet } from '@effect/atom-react';
import type { WorkspaceId } from '../../client/workspaces';
import { PlaceHeading, PlacePage } from '../places/page';
import { openPrompt } from '../session';
import { tryWorkspacesAgain } from '../workspace/view';
import { skillsTitle } from './messages';
import { SkillsSection } from './parts';
import { useSkillsState } from './state';
import { refreshSkills } from './view';

/**
 * The skills of the chosen workspace, a list with the bar (prd-007, "Read what the skills are for"). It only reads:
 * nothing here changes a skill.
 */
export default function Skills() {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadSkills = useAtomSet(refreshSkills);
  const prompt = useAtomSet(openPrompt);
  // Skills that never loaded are tried again with the workspace list behind the switcher, as the agents are.
  const onTryAgain = () => {
    refreshList();
    reloadSkills();
  };
  return (
    <PlacePage heading={({ id }) => <Heading workspace={id} />}>
      {({ id }, { now }) => (
        <SkillsSection
          workspace={id}
          now={now}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </PlacePage>
  );
}

const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => (
  <PlaceHeading title={skillsTitle} state={useSkillsState(workspace)} />
);
