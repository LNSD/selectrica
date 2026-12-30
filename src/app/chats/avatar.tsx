import type { ComponentProps } from 'react';
import { AgentAvatar as Drawn } from '../../design/avatar';
import type { Kept } from '../../services/agents';
import { AgentAvatar } from '../agents/avatar';

/** The picture of the agent a conversation is with, the placeholder for one the phone does not know. */
export const ChatAvatar = ({
  agent,
  size,
}: {
  readonly agent: Kept | undefined;
  readonly size: ComponentProps<typeof Drawn>['size'];
}) => (agent === undefined ? <Drawn size={size} /> : <AgentAvatar agent={agent} size={size} />);
