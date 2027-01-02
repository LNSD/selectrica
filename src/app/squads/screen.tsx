import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { space } from '../../design/space';
import { SquadRow } from '../../design/squad';
import { Text } from '../../design/text';
import type { SquadCopy } from '../../services/squads';
import { SavedCopyLine } from '../agents/saved-copy';
import { NothingYet } from '../launch-screen';
import { useIsCurrentPlace } from '../places/current';
import { PlaceHeading, PlacePage } from '../places/page';
import { unreadableItemText } from '../request-state/messages';
import { FailureNotice, HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { openPrompt } from '../session';
import { staleListTitle } from '../workspace/messages';
import { tryWorkspacesAgain } from '../workspace/view';
import { SquadAvatar } from './avatar';
import {
  aboutText,
  loadingSquadsText,
  noSquads,
  notLoadedText,
  squadRowName,
  squadsTitle,
  stateLine,
} from './messages';
import { sizeOf, tallyOf } from './now';
import { useSquadsState } from './state';
import {
  refreshSquads,
  type SquadsShown,
  usePullToRefresh,
  useReadOnOpening,
  useSquads,
} from './view';

/**
 * The squads of the chosen workspace, a list with the bar (prd-007, "See which squad needs you"),
 * in the server's order. It only reads: nothing here changes a squad or gives it work.
 */
export default function Squads() {
  const refreshControl = usePullToRefresh();
  useReadOnOpening(useIsCurrentPlace());
  return (
    <PlacePage heading={({ id }) => <Heading workspace={id} />} refreshControl={refreshControl}>
      {({ id }, { now }) => <Section workspace={id} now={now} />}
    </PlacePage>
  );
}

const Heading = ({ workspace }: { readonly workspace: WorkspaceId }) => (
  <PlaceHeading title={squadsTitle} state={useSquadsState(workspace)} />
);

const Section = ({ workspace, now }: { readonly workspace: WorkspaceId; readonly now: number }) => {
  const shown = useSquads(workspace);
  const refreshList = useAtomSet(tryWorkspacesAgain);
  const refresh = useAtomSet(refreshSquads);
  const lastTry = useAtomValue(refreshSquads);
  const prompt = useAtomSet(openPrompt);
  const { ready, copy, lists } = shown;
  if (!shown.isRead || ready === undefined) return <NothingYet />;
  const held = <HeldNotice until={heldTap(lastTry, ready.failure)} />;
  if (copy === undefined)
    return (
      <View style={styles.section}>
        <NotLoaded
          failure={ready.failure}
          loading={ready.refreshing}
          loadingText={loadingSquadsText}
          notLoadedText={notLoadedText}
          // Squads that never loaded are tried again with the workspace list behind the switcher, as the agents are.
          onTryAgain={() => {
            refreshList();
            refresh();
          }}
          onSignInAgain={() => prompt()}
        />
        {held}
      </View>
    );
  return (
    <View style={styles.section}>
      {Option.isSome(ready.failure) ? (
        // Pulling the list down tries again.
        <FailureNotice
          failure={ready.failure.value}
          staleTitle={staleListTitle}
          onSignInAgain={() => prompt()}
        />
      ) : null}
      {held}
      <SavedCopyLine lists={lists} now={now} />
      {copy.squads.length === 0 && copy.unreadable === 0 ? (
        <View style={styles.empty}>
          <Text variant="headline">{noSquads.title}</Text>
          <Text color="textSecondary">{noSquads.body}</Text>
        </View>
      ) : (
        <Rows shown={shown} copy={copy} />
      )}
    </View>
  );
};

const Rows = ({ shown, copy }: { readonly shown: SquadsShown; readonly copy: SquadCopy }) => {
  const navigation = useNavigation();
  return (
    <View testID="squad-rows">
      {copy.squads.map((squad, index) => {
        const tally = tallyOf(squad, copy, shown.now);
        const state = tally && stateLine(tally, tally.saved || shown.isStale);
        const about = aboutText(shown.leaderOf(squad), sizeOf(squad, copy));
        const description = squad.description?.trim() || undefined;
        return (
          <SquadRow
            key={squad.id}
            name={squadRowName(squad.name, about, state, description)}
            title={squad.name}
            lead={<SquadAvatar squad={squad} size="row" />}
            description={description}
            about={about}
            state={state}
            last={index === copy.squads.length - 1}
            onPress={() => navigation.navigate('Squad', { squad: squad.id })}
          />
        );
      })}
      {Array.from({ length: copy.unreadable }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
        <Text key={index} style={styles.unreadable}>
          {unreadableItemText}
        </Text>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  section: { gap: space[3] },
  empty: { gap: space[1] },
  unreadable: { paddingVertical: space[3] },
});
