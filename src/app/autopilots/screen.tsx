import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { usePullControl } from '../pull-control';
import { SignedIn, type SignedInShown } from '../signed-in';
import { HomeView } from '../workspace/home-view';
import type { Under } from '../workspace/under';
import { AutopilotsSection } from './parts';
import { pullAutopilots } from './view';

const under: ReadonlyArray<Under> = ['Home'];

/** The autopilots of the chosen workspace, opened from Home (prd-007, "Check the autopilots"), under the same bar. */
export default function Autopilots() {
  return <SignedIn>{(shown) => <ChosenAutopilots {...shown} />}</SignedIn>;
}

const ChosenAutopilots = ({ notice }: SignedInShown) => {
  const pull = useAtomSet(pullAutopilots);
  const { waiting } = useAtomValue(pullAutopilots);
  const refreshControl = usePullControl({ refreshing: waiting, onRefresh: () => pull() });
  return (
    <HomeView under={under} notice={notice} refreshControl={refreshControl}>
      {({ id }) => <AutopilotsSection workspace={id} />}
    </HomeView>
  );
};
