import { useAtomValue } from '@effect/atom-react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { Avatar } from '../../design/avatar';
import type { Listed } from '../../services/workspace';
import { workspaceLogos } from './view';

/** A workspace's avatar: the logo the phone holds for it, or its initial. */
export const WorkspaceAvatar = ({ workspace }: { readonly workspace: Listed }) => {
  const logos = useAtomValue(workspaceLogos);
  return (
    <Avatar
      name={workspace.name}
      image={AsyncResult.isSuccess(logos) ? logos.value.get(workspace.id) : undefined}
    />
  );
};
