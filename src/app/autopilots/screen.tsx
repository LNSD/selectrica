import { useAtomSet, useAtomValue } from '@effect/atom-react';
import type { WorkspaceId } from '../../client/workspaces';
import { PlaceHeading, PlacePage } from '../places/page';
import { usePullControl } from '../pull-control';
import { SavedAfterName } from '../workspace/page';
import { autopilotsTitle } from './messages';
import { AutopilotsSection } from './parts';
import { useAutopilotsState } from './state';
import { pullAutopilots, useAutopilotsOf } from './view';

/** The autopilots of the chosen workspace, one of the app's places (prd-007, "Check the autopilots"). */
export default function Autopilots() {
  const pull = useAtomSet(pullAutopilots);
  const { waiting } = useAtomValue(pullAutopilots);
  const refreshControl = usePullControl({ refreshing: waiting, onRefresh: () => pull() });
  return (
    <PlacePage
      heading={({ id }) => <Heading workspace={id} />}
      saved={({ id }, { now }) => <Saved workspace={id} now={now} />}
      refreshControl={refreshControl}
    >
      {({ id }) => <AutopilotsSection workspace={id} />}
    </PlacePage>
  );
}

const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => (
  <PlaceHeading title={autopilotsTitle} {...useAutopilotsState(workspace)} />
);

const Saved = ({ workspace, now }: { readonly workspace: WorkspaceId; readonly now: number }) => {
  const { refused, copy, readingOf } = useAutopilotsOf(workspace);
  return !refused && copy !== undefined && readingOf(copy).stale ? (
    <SavedAfterName loadedAt={copy.loadedAt} now={now} />
  ) : null;
};
