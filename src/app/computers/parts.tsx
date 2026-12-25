import { useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { StyleSheet, View } from 'react-native';
import type { AccountId } from '../../client/account';
import type { WorkspaceId } from '../../client/workspaces';
import { ComputerCard } from '../../design/computer-card';
import { CountTile, FactTiles } from '../../design/fact-tile';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { NothingYet } from '../launch-screen';
import { unreadableItemText } from '../request-state/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { SavedDate } from '../request-state/saved-data';
import { loadedText } from '../workspace/messages';
import { cardOf } from './card';
import { offlineCount } from './counts';
import { loadingRuntimesText, noRuntimes, notLoadedText } from './messages';
import { refreshComputers, useAgentsToCount, useComputersOf } from './view';

/**
 * The chosen workspace's computers: how many are online and offline, then a card for each. The saved copy shows at once,
 * then the list as live updates keep it, a change arriving in its card with nothing else moving. As the cards count
 * agents too, the date shows once either list has stopped being current, and is then the older one's.
 */
export const ComputersSection = ({
  workspace,
  account,
  now,
  onTryAgain,
  onSignInAgain,
}: {
  /** The workspace the screen names; another's computers are never shown under it, not even while a switch lands. */
  readonly workspace: WorkspaceId;
  readonly account: AccountId;
  readonly now: number;
  /** The next step of a first load that failed. */
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const { ready, savedCopy } = useComputersOf(workspace);
  const agents = useAgentsToCount(workspace);
  const lastTry = useAtomValue(refreshComputers);
  if (ready === undefined) return <NothingYet />;

  const body = Option.match(ready.copy, {
    onNone: () => (
      <>
        <NotLoaded
          failure={ready.failure}
          loading={ready.refreshing}
          loadingText={loadingRuntimesText}
          notLoadedText={notLoadedText}
          onTryAgain={onTryAgain}
          onSignInAgain={onSignInAgain}
        />
        <HeldNotice until={heldTap(lastTry, ready.failure)} />
      </>
    ),
    onSome: ({ computers, unreadable, loadedAt }) => {
      const offline = offlineCount(computers);
      const agentsLoadedAt = Option.match(agents.copy, {
        onNone: () => loadedAt,
        onSome: (copy) => copy.loadedAt,
      });
      return (
        <>
          {computers.length === 0 ? null : (
            <FactTiles>
              <CountTile state="online" count={computers.length - offline} />
              <CountTile state="offline" count={offline} />
            </FactTiles>
          )}
          <SavedDate
            stale={savedCopy || (Option.isSome(agents.copy) && agents.savedCopy)}
            loadTime={loadedText(Math.min(loadedAt, agentsLoadedAt), now)}
            refreshing={ready.refreshing}
          />
          {computers.length === 0 && unreadable === 0 ? (
            <View style={styles.empty}>
              <Text variant="headline">{noRuntimes.title}</Text>
              <Text color="textSecondary">{noRuntimes.body}</Text>
            </View>
          ) : null}
          {computers.map((computer) => (
            <ComputerCard
              key={computer.key}
              {...cardOf(computer, {
                agents: Option.map(agents.copy, (copy) => copy.agents),
                account,
                now,
              })}
            />
          ))}
          {Array.from({ length: unreadable }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
            <Text key={index}>{unreadableItemText}</Text>
          ))}
        </>
      );
    },
  });

  return <View style={styles.section}>{body}</View>;
};

const styles = StyleSheet.create({
  section: { gap: space[3] },
  empty: { gap: space[1] },
});
