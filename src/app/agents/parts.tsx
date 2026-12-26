import { useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Option } from 'effect';
import { type ComponentRef, useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import type { AgentId } from '../../client/agents';
import type { WorkspaceId } from '../../client/workspaces';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { Kept } from '../../services/agents';
import { useClock } from '../clock';
import { NothingYet } from '../launch-screen';
import { unreadableItemText } from '../request-state/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { PagePart } from '../workspace/page';
import { loadingAgentsText, noAgents, notLoadedText } from './messages';
import { AgentRow } from './row';
import { SavedCopyLine } from './saved-copy';
import { type Group, inGroups } from './standing';
import { refreshAgents, useAgentsOf } from './view';
import { groupTitle } from './work-messages';
import { useWork, type WorkView } from './work-view';

/** The stack this section's screen is in: only a native stack says when its transition has ended. */
type Navigation = NativeStackNavigationProp<Pick<ReactNavigation.RootParamList, 'Agent'>>;
type Row = ComponentRef<typeof View>;

/**
 * Opens an agent's detail, and gives a screen reader's focus back to the row it was opened from once the screen has
 * returned.
 */
const useOpenAgent = () => {
  const navigation = useNavigation<Navigation>();
  const rows = useRef(new Map<AgentId, Row>());
  const opened = useRef<AgentId>(undefined);
  useEffect(
    () =>
      navigation.addListener('transitionEnd', ({ data }) => {
        if (data.closing || opened.current === undefined) return;
        const row = rows.current.get(opened.current);
        opened.current = undefined;
        if (row !== undefined) AccessibilityInfo.sendAccessibilityEvent(row, 'focus');
      }),
    [navigation],
  );
  return {
    open: (id: AgentId) => {
      opened.current = id;
      navigation.navigate('Agent', { agent: id });
    },
    rowRef: (id: AgentId) => (row: Row | null) => {
      if (row === null) rows.current.delete(id);
      else rows.current.set(id, row);
    },
  };
};

/**
 * The chosen workspace's agents (prd-007, "Choose a workspace and read its agents" and "Refresh and recover"): the
 * saved copy at once, in the groups of `standingOf`, then the list as live updates keep it, a change arriving in its row.
 * The date shows only once the list has stopped being current, with nothing to press: the list catches up by itself.
 * Without a copy, loading, nothing loaded yet, a failed load and an empty list each look different.
 */
export const AgentsSection = ({
  workspace,
  now,
  openAt,
  onTryAgain,
  onSignInAgain,
}: {
  /** The workspace the screen names; another's agents are never shown under it, not even while a switch lands. */
  readonly workspace: WorkspaceId;
  readonly now: number;
  /** The group the list opens at; the top when undefined. */
  readonly openAt?: Group | undefined;
  /** The next step of a first load that failed. */
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const { ready, savedCopy } = useAgentsOf(workspace);
  const view = useWork(workspace);
  const { open, rowRef } = useOpenAgent();
  const lastTry = useAtomValue(refreshAgents);
  if (ready === undefined || !view.isRead) return <NothingYet />;

  const body = Option.match(ready.copy, {
    onNone: () => (
      <>
        <NotLoaded
          failure={ready.failure}
          loading={ready.refreshing}
          loadingText={loadingAgentsText}
          notLoadedText={notLoadedText}
          onTryAgain={onTryAgain}
          onSignInAgain={onSignInAgain}
        />
        <HeldNotice until={heldTap(lastTry, ready.failure)} />
      </>
    ),
    onSome: (copy) => (
      <>
        <SavedCopyLine
          lists={[{ ready, savedCopy, loadedAt: copy.loadedAt }, ...shownTasks(view.tasks)]}
          now={now}
        />
        {copy.agents.length === 0 && copy.unreadable === 0 ? (
          <View style={styles.empty}>
            <Text variant="headline">{noAgents.title}</Text>
            <Text color="textSecondary">{noAgents.body}</Text>
          </View>
        ) : (
          <View testID="agent-rows">
            <Groups agents={copy.agents} view={view} openAt={openAt} open={open} rowRef={rowRef} />
            {Array.from({ length: copy.unreadable }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
              <Text key={index} style={styles.unreadable}>
                {unreadableItemText}
              </Text>
            ))}
          </View>
        )}
      </>
    ),
  });

  return <View style={styles.section}>{body}</View>;
};

/** The tasks as one more list the date speaks for, while the rows show any of it. */
const shownTasks = ({ ready, savedCopy, copy }: WorkView['tasks']) =>
  ready === undefined || copy === undefined ? [] : [{ ready, savedCopy, loadedAt: copy.loadedAt }];

/** The agents under a heading for each group that has any, with how many it has. */
const Groups = ({
  agents,
  view,
  openAt,
  open,
  rowRef,
}: {
  readonly agents: ReadonlyArray<Kept>;
  readonly view: WorkView;
  readonly openAt: Group | undefined;
} & ReturnType<typeof useOpenAgent>) => {
  const now = useClock();
  return inGroups(agents.map(view.of)).map(({ group, items }, place) => (
    <PagePart
      key={group}
      opensHere={group === openAt}
      testID={`group ${group}`}
      style={place === 0 ? undefined : styles.group}
    >
      <View
        accessible
        role="heading"
        accessibilityLabel={`${groupTitle[group]}, ${items.length}`}
        style={styles.heading}
      >
        <Text variant="footnoteStrong" color="textSecondary" style={styles.title}>
          {groupTitle[group]}
        </Text>
        <Text variant="footnoteStrong" color="textSecondary">
          {items.length}
        </Text>
      </View>
      {items.map((shown, index) => (
        <AgentRow
          key={shown.agent.id}
          ref={rowRef(shown.agent.id)}
          shown={shown}
          now={now}
          last={index === items.length - 1}
          onPress={() => open(shown.agent.id)}
        />
      ))}
    </PagePart>
  ));
};

const styles = StyleSheet.create({
  section: { gap: space[3] },
  empty: { gap: space[1] },
  group: { marginTop: space[4] },
  heading: { flexDirection: 'row', gap: space[3], paddingVertical: space[2] },
  title: { flex: 1 },
  unreadable: { paddingVertical: space[3] },
});
