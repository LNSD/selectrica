import { useAtomValue } from '@effect/atom-react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import type { ComponentProps } from 'react';
import { AgentAvatar as Drawn } from '../../design/avatar';
import type { Kept } from '../../services/agents';
import { agentPictures } from './view';

/** An agent's avatar: its emoji, the picture the phone holds for it, or the placeholder. */
export const AgentAvatar = ({
  agent,
  size,
}: {
  readonly agent: Kept;
  readonly size: ComponentProps<typeof Drawn>['size'];
}) => {
  const pictures = useAtomValue(agentPictures);
  return (
    <Drawn
      size={size}
      emoji={agent.emoji}
      image={AsyncResult.isSuccess(pictures) ? pictures.value.get(agent.id) : undefined}
    />
  );
};
