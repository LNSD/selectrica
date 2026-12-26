import { Option } from 'effect';
import type { ComponentProps, ReactNode } from 'react';
import { Waiting } from '../../design/busy';
import type { Listed } from '../../services/workspace';
import { Replace } from '../replace';
import { loadingWorkspacesText } from './messages';
import { WorkspacePage } from './page';
import { type Under, useUnder } from './under';

/**
 * One view of the chosen workspace, under the same bar as Home, with the screens of `under` below it however it was opened.
 * A first workspace list still loading is waited for. With no workspace to show, Home takes its place and says why.
 */
export const HomeView = ({
  under,
  notice,
  refreshControl,
  children,
}: {
  readonly under: ReadonlyArray<Under>;
  readonly notice: ReactNode;
  readonly refreshControl?: ComponentProps<typeof WorkspacePage>['refreshControl'];
  readonly children: (workspace: Listed) => ReactNode;
}) => {
  useUnder(under);
  return (
    <WorkspacePage
      notice={notice}
      refreshControl={refreshControl}
      without={({ snapshot, refreshing }) =>
        Option.isNone(snapshot) && refreshing ? (
          <Waiting mode="area" text={loadingWorkspacesText} />
        ) : (
          <Replace to="Home" />
        )
      }
    >
      {children}
    </WorkspacePage>
  );
};
