import { useAtomSet } from '@effect/atom-react';
import { openPrompt } from '../session';
import { SignedIn, type SignedInShown } from '../signed-in';
import { WorkspaceScreen } from '../workspace/screen';
import { tryWorkspacesAgain } from '../workspace/view';
import { SkillsSection } from './parts';
import { refreshSkills } from './view';

/**
 * The skills of the chosen workspace, opened from Team home (prd-007, "Read what the skills are for"). It only reads:
 * nothing here changes a skill.
 */
export default function Skills() {
  return <SignedIn>{(shown) => <ChosenSkills {...shown} />}</SignedIn>;
}

const ChosenSkills = ({ notice, now }: SignedInShown) => {
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const reloadSkills = useAtomSet(refreshSkills);
  const prompt = useAtomSet(openPrompt);
  // Skills that never loaded are tried again with the workspace list behind the switcher, as the agents are.
  const onTryAgain = () => {
    refreshList();
    reloadSkills();
  };
  return (
    <WorkspaceScreen notice={notice}>
      {({ id }) => (
        <SkillsSection
          workspace={id}
          now={now}
          onTryAgain={onTryAgain}
          onSignInAgain={() => prompt()}
        />
      )}
    </WorkspaceScreen>
  );
};
