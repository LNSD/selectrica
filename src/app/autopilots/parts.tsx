import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { AutopilotRow } from '../../design/autopilot-row';
import { FilterChips } from '../../design/filter-chips';
import { Icon } from '../../design/icon';
import { Auto } from '../../design/icons';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { AutopilotCopy } from '../../services/autopilots';
import type { ReadyList } from '../../services/workspace-list';
import { SectionTitle } from '../agents/section';
import { NothingYet } from '../launch-screen';
import { useIsCurrentPlace } from '../places/current';
import { unreadableItemText } from '../request-state/messages';
import { HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { SavedDate } from '../request-state/saved-data';
import { openPrompt } from '../session';
import { savedText } from '../workspace/messages';
import {
  allowanceUsedUp,
  didNotLoad,
  groupTitle,
  loadingAutopilotsText,
  narrowingLabel,
  noAutopilots,
  notAvailable,
  notLoadedText,
  rowText,
  sinceText,
} from './messages';
import {
  hasUntoldRun,
  inGroups,
  isNew,
  type Narrowing,
  narrowed,
  type Reading,
  rowMarkOf,
} from './standing';
import {
  reloadAutopilots,
  tryAutopilotsAgain,
  useAutopilotsOf,
  useLastVisit,
  useRunnerName,
} from './view';

/**
 * The chosen workspace's autopilots: what needs a person, what runs next, what starts on request and what is paused.
 * The list held shows at once and loads again as it opens. It only reads: nothing here changes an autopilot.
 */
export const AutopilotsSection = ({ workspace }: { readonly workspace: WorkspaceId }) => {
  const { ready, refused, copy, readingOf } = useAutopilotsOf(workspace);
  const reload = useAtomSet(reloadAutopilots);
  const isCurrent = useIsCurrentPlace();
  useEffect(() => {
    if (isCurrent) reload();
  }, [isCurrent, reload]);

  if (ready === undefined) return <NothingYet />;
  if (refused) return <Centred title={notAvailable.title} body={notAvailable.body} />;
  if (copy === undefined) return <NoList ready={ready} />;
  return <Loaded key={workspace} ready={ready} copy={copy} reading={readingOf(copy)} />;
};

/** In place of a list: a title and what it means, with the autopilots' own symbol. */
const Centred = ({ title, body }: { readonly title: string; readonly body: string }) => (
  <View style={styles.centred}>
    <Icon icon={Auto} size={24} color="textSecondary" />
    <Text variant="headline" style={styles.centredText}>
      {title}
    </Text>
    <Text variant="subhead" color="textSecondary" style={styles.centredText}>
      {body}
    </Text>
  </View>
);

/** Nothing loaded: the first load, how it failed and the way to try it again. */
const NoList = ({ ready }: { readonly ready: ReadyList<AutopilotCopy> }) => {
  const load = useAtomSet(tryAutopilotsAgain);
  const lastTry = useAtomValue(tryAutopilotsAgain);
  const prompt = useAtomSet(openPrompt);
  return (
    <>
      <NotLoaded
        failure={ready.failure}
        loading={ready.refreshing}
        loadingText={loadingAutopilotsText}
        notLoadedText={notLoadedText}
        failedWords={didNotLoad}
        onTryAgain={() => load()}
        onSignInAgain={() => prompt()}
      />
      <HeldNotice until={heldTap(lastTry, ready.failure)} />
    </>
  );
};

const Loaded = ({
  ready,
  copy,
  reading,
}: {
  readonly ready: ReadyList<AutopilotCopy>;
  readonly copy: AutopilotCopy;
  readonly reading: Reading;
}) => {
  const { autopilots, unreadable, loadedAt } = copy;
  const { now, stale, heldUntil } = reading;
  const navigation = useNavigation();
  const [narrowing, setNarrowing] = useState<Narrowing>('all');
  const since = useLastVisit(ready, loadedAt);
  const runnerName = useRunnerName(ready.workspace);
  const news = sinceText(autopilots, since, now);

  // The server says nothing when it drops a run it reached too late, so the list is asked for once its time is past.
  const reload = useAtomSet(reloadAutopilots);
  const isUntold = hasUntoldRun(autopilots, reading);
  useEffect(() => {
    if (isUntold) reload();
  }, [isUntold, reload]);

  const sets = narrowed(autopilots);
  const option = (value: Narrowing) => ({
    value,
    label: narrowingLabel(value, sets[value].length),
  });
  // Whether it may be out of date is in `reading` already, the connection's own problem included.
  const dated =
    stale || news !== undefined ? (
      <View>
        <SavedDate
          stale={stale}
          loadTime={savedText(loadedAt, now)}
          refreshing={ready.refreshing}
        />
        {news === undefined ? null : (
          <Text variant="footnote" color="textSecondary">
            {news}
          </Text>
        )}
      </View>
    ) : null;
  if (autopilots.length === 0 && unreadable === 0)
    return (
      <Section>
        {dated}
        <Centred title={noAutopilots.title} body={noAutopilots.body} />
      </Section>
    );
  return (
    <Section>
      {dated}
      {heldUntil === undefined ? null : (
        <Message
          kind="warning"
          title={allowanceUsedUp.title}
          body={allowanceUsedUp.body(heldUntil, now)}
        />
      )}
      <FilterChips
        options={[option('all'), option('active'), option('paused')]}
        value={narrowing}
        onChange={setNarrowing}
      />
      {inGroups(sets[narrowing]).map(({ group, items }) => (
        <View key={group} testID={`group ${group}`}>
          <SectionTitle title={groupTitle[group]} aside={items.length} />
          {items.map((autopilot, index) => {
            const isNews = isNew(autopilot, since);
            return (
              <AutopilotRow
                key={autopilot.id}
                mark={rowMarkOf(autopilot, reading, isNews)}
                title={autopilot.title}
                sentence={rowText(autopilot, reading, isNews)}
                who={runnerName(autopilot)}
                isNew={isNews}
                last={index === items.length - 1}
                onPress={() => navigation.navigate('Autopilot', { autopilot: autopilot.id })}
              />
            );
          })}
        </View>
      ))}
      {Array.from({ length: narrowing === 'all' ? unreadable : 0 }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
        <Text key={index}>{unreadableItemText}</Text>
      ))}
    </Section>
  );
};

const Section = ({ children }: { readonly children: ReactNode }) => (
  <View style={styles.section}>{children}</View>
);

const styles = StyleSheet.create({
  section: { gap: space[4] },
  centred: { marginTop: space[12], alignItems: 'center', gap: space[1] },
  centredText: { textAlign: 'center' },
});
