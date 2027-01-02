import { useAtomValue } from '@effect/atom-react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import type { ComponentProps } from 'react';
import { AgentAvatar as Drawn } from '../../design/avatar';
import type { Kept } from '../../services/agents';
import { agentPictures } from './view';

/** What an agent is drawn by, where a part of the design system draws it: its emoji, and the picture the phone holds. */
export const useAgentPicture = () => {
  const pictures = useAtomValue(agentPictures);
  return (agent: Kept | undefined) => ({
    emoji: agent?.emoji,
    image:
      agent !== undefined && AsyncResult.isSuccess(pictures)
        ? pictures.value.get(agent.id)
        : undefined,
  });
};

/** An agent's avatar: its emoji, the picture the phone holds for it, or the placeholder. */
export const AgentAvatar = ({
  agent,
  size,
}: {
  readonly agent: Kept;
  readonly size: ComponentProps<typeof Drawn>['size'];
}) => <Drawn size={size} {...useAgentPicture()(agent)} />;
