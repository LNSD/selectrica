import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { refreshAgents } from '../agents/view';
import { FailureNotice, HeldNotice, heldTap } from '../request-state/request-view';
import { openPrompt } from '../session';
import { loadingAgentsText } from './messages';
import type { WorkspaceAgents } from './view';

/**
 * Why the agents on the computers are not known, with their own try again, when their load failed and the phone holds no
 * list of them; nothing otherwise. `title` says what failed where nothing beside it does.
 */
export const AgentsNotice = ({
  agents: { copy, failure, refreshing },
  title,
}: {
  readonly agents: WorkspaceAgents;
  readonly title?: string;
}) => {
  const load = useAtomSet(refreshAgents);
  const lastTry = useAtomValue(refreshAgents);
  const prompt = useAtomSet(openPrompt);
  if (Option.isSome(copy) || Option.isNone(failure)) return null;
  return (
    <>
      <FailureNotice
        failure={failure.value}
        {...(title === undefined ? {} : { staleTitle: title })}
        onTryAgain={() => load()}
        onSignInAgain={() => prompt()}
        retryingText={refreshing ? loadingAgentsText : undefined}
      />
      <HeldNotice until={heldTap(lastTry, failure)} />
    </>
  );
};
