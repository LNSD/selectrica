import type { StaticScreenProps } from '@react-navigation/native';
import { Option } from 'effect';
import { StyleSheet, View } from 'react-native';
import { ActionRow, RowCard } from '../../design/card-rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { runsAtOnce } from '../../services/autopilot-page';
import { usePullControl } from '../pull-control';
import { unreadableItemText } from '../request-state/messages';
import { PartNotLoaded, PartNotUpdated } from '../request-state/part-not-loaded';
import { SavedDate } from '../request-state/saved-data';
import { ScreenScroll } from '../screen-scroll';
import { savedText } from '../workspace/messages';
import { OnAutopilot, type OnAutopilotShown } from './on-autopilot';
import { olderRunsText, runsText } from './page-messages';
import { useRuns } from './page-view';
import { Loading, usePart, useRunRows } from './run-rows';
import { inRows } from './runs';

/** Every run of one autopilot, the newest first and twenty at a time, opened from its page. */
export default function AllRuns({ route }: StaticScreenProps<{ readonly autopilot: string }>) {
  return <OnAutopilot id={route.params.autopilot}>{(shown) => <Loaded {...shown} />}</OnAutopilot>;
}

const nothing = () => {};

const Loaded = ({ autopilot, list, reading, workspace, runner, notice }: OnAutopilotShown) => {
  const { now, stale } = reading;
  const runs = useRuns(list, autopilot.id);
  const part = usePart(runs);
  const read = Option.getOrUndefined(runs?.read ?? Option.none());
  const rows = useRunRows(read === undefined ? [] : inRows(read), {
    place: list,
    slug: workspace.slug,
    runner,
    now,
  });
  const loadsMore = part.loading && runs?.wantsMore === true;
  const refreshControl = usePullControl({
    refreshing: part.loading && read !== undefined && !loadsMore,
    onRefresh: part.onTryAgain,
  });
  const title = <Text variant="headline">{autopilot.title}</Text>;
  if (runs === undefined || read === undefined)
    return (
      <ScreenScroll refreshControl={refreshControl}>
        {notice}
        {title}
        <PartNotLoaded
          {...part}
          texts={runsText}
          placeholder={<Loading text={runsText.loading} />}
        />
      </ScreenScroll>
    );
  const { total, seen, isAll, unreadable, loadedAt } = read;
  // A load for more that failed is tried again below, and is not offered twice.
  const offersMore = !isAll && !(runs.wantsMore && Option.isSome(part.failure));
  return (
    <ScreenScroll refreshControl={refreshControl}>
      {notice}
      <View style={styles.top}>
        {title}
        <SavedDate
          stale={stale || Option.isSome(part.failure)}
          loadTime={savedText(loadedAt, now)}
          refreshing={part.loading}
        />
      </View>
      {total === 0 ? (
        <Text color="textSecondary">{runsText.none}</Text>
      ) : (
        <>
          <Text variant="subhead" color="textSecondary">
            {runsText.newestFirst(total)}
          </Text>
          <RowCard>
            {rows}
            {offersMore ? (
              <ActionRow
                label={
                  loadsMore
                    ? runsText.loadingMore
                    : runsText.loadMore(Math.min(runsAtOnce, total - seen))
                }
                opens="more"
                onPress={loadsMore ? nothing : runs.showMore}
              />
            ) : null}
          </RowCard>
        </>
      )}
      {Array.from({ length: unreadable }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
        <Text key={index}>{unreadableItemText}</Text>
      ))}
      <PartNotUpdated {...part} texts={olderRunsText} />
      {/* Only a list that went on past its first load leaves the reader to wonder where it ends. */}
      {isAll && seen > runsAtOnce ? (
        <Text variant="footnote" color="textSecondary" style={styles.end}>
          {runsText.end(total)}
        </Text>
      ) : null}
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  top: { gap: space[1] },
  end: { textAlign: 'center' },
});
