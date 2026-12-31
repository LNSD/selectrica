import { Option } from 'effect';
import type { ComponentProps, ReactNode } from 'react';
import { Waiting } from '../../design/busy';
import type { Listed } from '../../services/workspace';
import { Replace } from '../replace';
import { loadingWorkspacesText } from './messages';
import { WorkspacePage } from './page';

/**
 * A screen about the chosen workspace that opens over the places, headed by the workspace's name. A first workspace list
 * still loading is waited for. With no workspace to show, the places take its place, where a page says why.
 */
export const WorkspaceScreen = ({
  notice,
  refreshControl,
  onScrollBeginDrag,
  children,
}: {
  readonly notice: ReactNode;
  readonly refreshControl?: ComponentProps<typeof WorkspacePage>['refreshControl'];
  readonly onScrollBeginDrag?: () => void;
  readonly children: (workspace: Listed) => ReactNode;
}) => (
  <WorkspacePage
    notice={notice}
    refreshControl={refreshControl}
    {...(onScrollBeginDrag && { onScrollBeginDrag })}
    without={({ snapshot, refreshing }) =>
      Option.isNone(snapshot) && refreshing ? (
        <Waiting mode="area" text={loadingWorkspacesText} />
      ) : (
        <Replace to="Places" />
      )
    }
  >
    {children}
  </WorkspacePage>
);
