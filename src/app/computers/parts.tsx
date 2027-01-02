import { useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { StyleSheet, View } from 'react-native';
import type { AccountId } from '../../client/account';
import type { WorkspaceId } from '../../client/workspaces';
import { ComputerCard } from '../../design/computer-card';
import { CountTile, FactTiles } from '../../design/fact-tile';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { statusOf } from '../agents/standing';
import { useWork } from '../agents/work-view';
import { NothingYet } from '../launch-screen';
import { unreadableItemText } from '../request-state/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { PagePart } from '../workspace/page';
import { AgentsNotice } from './agents-notice';
import { cardOf } from './card';
import { offlineCount } from './counts';
import { agentsFailedText, loadingRuntimesText, noRuntimes, notLoadedText } from './messages';
import { ComputersDate } from './saved-date';
import { refreshComputers, useComputersOf, useWorkspaceAgents } from './view';

/** Where the list is asked to open. Each time it is asked is an object of its own. */
export type OpenAtOffline = {
  readonly at?: 'offline';
};

/**
 * The chosen workspace's computers: how many are online and offline, then a card for each. The saved copy shows at once,
 * then the list as live updates keep it, a change arriving in its card with nothing else moving.
 */
export const ComputersSection = ({
  workspace,
  account,
  now,
  openAt,
  onTryAgain,
  onSignInAgain,
}: {
  /** The workspace the screen names; another's computers are never shown under it, not even while a switch lands. */
  readonly workspace: WorkspaceId;
  readonly account: AccountId;
  readonly now: number;
  /** Whether the list opens at the first computer that is offline; it stays where it is when undefined. */
  readonly openAt: OpenAtOffline | undefined;
  /** The next step of a first load that failed. */
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const { ready, savedCopy } = useComputersOf(workspace);
  const agents = useWorkspaceAgents(workspace);
  const work = useWork(workspace);
  const navigation = useNavigation();
  const lastTry = useAtomValue(refreshComputers);
  if (ready === undefined || !work.isRead) return <NothingYet />;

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
      const firstOffline = computers.find(({ online }) => !online);
      return (
        <>
          {computers.length === 0 ? null : (
            <FactTiles>
              <CountTile state="online" count={computers.length - offline} />
              <CountTile state="offline" count={offline} />
            </FactTiles>
          )}
          <ComputersDate
            loadedAt={loadedAt}
            savedCopy={savedCopy}
            refreshing={ready.refreshing}
            agents={agents}
            now={now}
          />
          {computers.length === 0 ? null : (
            <AgentsNotice agents={agents} title={agentsFailedText} />
          )}
          {computers.length === 0 && unreadable === 0 ? (
            <View style={styles.empty}>
              <Text variant="headline">{noRuntimes.title}</Text>
              <Text color="textSecondary">{noRuntimes.body}</Text>
            </View>
          ) : null}
          {computers.map((computer) => (
            <PagePart
              key={computer.key}
              opensHere={openAt?.at === 'offline' && computer === firstOffline ? openAt : undefined}
            >
              <ComputerCard
                {...cardOf(computer, {
                  agents,
                  statusOf: (agent) => statusOf(work.of(agent)),
                  account,
                  now,
                })}
                onPress={() => navigation.navigate('Runtime', { computer: computer.key })}
              />
            </PagePart>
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
