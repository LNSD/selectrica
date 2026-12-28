import { useAtomRefresh, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { DateTime, Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { activityLimit } from '../../client/activity';
import { capabilityNames } from '../../client/capabilities';
import { OutcomeStrip } from '../../design/outcome-strip';
import { Panel } from '../../design/panel';
import { DetailRow } from '../../design/rows';
import { Segmented } from '../../design/segmented';
import { space } from '../../design/space';
import { StatTiles } from '../../design/stat-tiles';
import { Text } from '../../design/text';
import { TimelineGap, TimelineRow } from '../../design/timeline';
import type { Status } from '../../services/connection-status';
import { useConnectionStatus } from '../connection/view';
import { NothingYet } from '../launch-screen';
import { capabilityLabels, supportedText, timeOfDay } from '../request-state/messages';
import { ScreenScroll } from '../screen-scroll';
import { SignedIn, type SignedInShown } from '../signed-in';
import { dayAndTime, dayAtTime } from '../when';
import { CopyDiagnostics } from './copy';
import { installedText } from './installed';
import {
  featuresText,
  featuresTitle,
  featuresUnknown,
  keptText,
  noFailuresText,
  noneText,
  nothingYetText,
  onlyLastText,
  quietText,
  sinceText,
  tileLabels,
  tookText,
  tooOldLabel,
} from './messages';
import {
  countOf,
  isFailed,
  outcomesOf,
  quietBefore,
  requestsOf,
  type ShownEntry,
  shownEntries,
  spokenEntry,
  stripEnds,
  tookWords,
} from './shown';
import { type ActivityRecord, openedRecord } from './view';

/**
 * What the app did since it opened, for the person and for whoever runs their server: a summary, the timeline and the
 * server's features. The record is read when the screen opens and when it is pulled down, so nothing moves in between.
 */
export default function Diagnostics() {
  return <SignedIn>{({ session, now }) => <Loaded session={session} now={now} />}</SignedIn>;
}

const Loaded = ({ session, now }: Pick<SignedInShown, 'session' | 'now'>) => {
  const status = useConnectionStatus();
  const record = useAtomValue(openedRecord);
  if (status === undefined || !AsyncResult.isSuccess(record)) return <NothingYet />;
  return <Shown session={session} status={status} record={record.value} now={now} />;
};

/** A time with its day before it, unless that is today. */
const withDay = (day: string, time: string) => (day === 'today' ? time : `${day}, ${time}`);

/** The time of an entry, to the second. */
const entryTime = (at: number, now: number) =>
  withDay(dayAndTime(at, now).day, timeOfDay(DateTime.makeUnsafe(at)));

/** The time at one end of the strip. */
const endTime = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return withDay(day, time);
};

const Shown = ({
  session,
  status,
  record: { since, entries },
  now,
}: Pick<SignedInShown, 'session' | 'now'> & {
  readonly status: Status;
  readonly record: ActivityRecord;
}) => {
  const readAgain = useAtomRefresh(openedRecord);
  const shown = shownEntries(entries);
  const sinceWhen = dayAtTime(DateTime.toEpochMillis(since), now);
  return (
    // Reading takes no time, so nothing is left turning once the pull ends.
    <ScreenScroll refreshControl={<RefreshControl refreshing={false} onRefresh={readAgain} />}>
      <Summary shown={shown} since={sinceWhen} now={now} />
      <CopyDiagnostics url={session.url} signIn={session} status={status} />
      <Activity shown={shown} since={sinceWhen} now={now} />
      <Text variant="footnote" color="textSecondary">
        {entries.length < activityLimit ? keptText : `${keptText} ${onlyLastText(activityLimit)}`}
      </Text>
      <Features status={status} />
      <Text variant="footnote" color="textSecondary">
        {`App ${installedText()}`}
      </Text>
    </ScreenScroll>
  );
};

interface Listed {
  readonly shown: ReadonlyArray<ShownEntry>;
  /** When the record starts. */
  readonly since: string;
  readonly now: number;
}

const Summary = ({ shown, since, now }: Listed) => {
  const ends = stripEnds(shown);
  const { count, slowest } = requestsOf(shown);
  return (
    <View style={styles.summary}>
      <Panel title={sinceText(since)}>
        {ends === undefined ? null : (
          <OutcomeStrip
            outcomes={outcomesOf(shown)}
            start={endTime(ends.first, now)}
            end={endTime(ends.last, now)}
          />
        )}
      </Panel>
      <StatTiles
        tiles={[
          { label: tileLabels.requests, value: String(count) },
          { label: tileLabels.failed, value: String(countOf(shown).failed) },
          {
            label: tileLabels.slowest,
            value: Option.match(slowest, {
              onNone: () => noneText,
              onSome: (took) => tookText(took),
            }),
          },
        ]}
      />
    </View>
  );
};

const Activity = ({ shown, since, now }: Listed) => {
  const navigation = useNavigation();
  const [filter, setFilter] = useState<'all' | 'failed'>('all');
  const { all, failed } = countOf(shown);
  if (all === 0) return <Text>{nothingYetText(since)}</Text>;
  const listed = filter === 'all' ? shown : shown.filter(isFailed);
  // Between failures alone, what lies between two rows is not a time with nothing recorded.
  const quiet = filter === 'all' ? quietBefore(shown) : new Map<number, number>();
  return (
    <View style={styles.activity}>
      <Segmented
        options={[
          { value: 'all', label: `All ${all}` },
          { value: 'failed', label: `Failed ${failed}` },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {listed.length === 0 ? <Text>{noFailuresText}</Text> : null}
      <View>
        {listed.map((entry, index) => {
          const { place, at, title, sentences, run } = entry;
          const time = entryTime(at, now);
          const gap = quiet.get(place);
          return (
            <View key={place}>
              <TimelineRow
                name={spokenEntry(entry, time)}
                time={time}
                title={title}
                words={sentences.length === 0 ? undefined : sentences.join('. ')}
                run={
                  run === undefined
                    ? undefined
                    : { outcome: run.outcome, share: run.share, took: tookWords(run) }
                }
                leadsOn={index < listed.length - 1 && gap === undefined}
                onPress={() => navigation.navigate('DiagnosticsEntry', { entry: String(place) })}
              />
              {gap === undefined ? null : <TimelineGap words={quietText(gap)} />}
            </View>
          );
        })}
      </View>
    </View>
  );
};

const Features = ({ status: { reported } }: { readonly status: Status }) => {
  if (Option.isNone(reported))
    return (
      <View>
        <Text variant="heading">{featuresTitle}</Text>
        <Text>{featuresUnknown}</Text>
      </View>
    );
  const { supports } = reported.value;
  const available = capabilityNames.filter((name) => supports[name]).length;
  return (
    <View>
      <Text variant="heading">{featuresTitle}</Text>
      <Text variant="subhead" color="textSecondary">
        {featuresText(available, capabilityNames.length)}
      </Text>
      {capabilityNames.map((name) => (
        <DetailRow
          key={name}
          label={capabilityLabels[name]}
          value={supports[name] ? supportedText : tooOldLabel}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  summary: { gap: space[2] },
  activity: { gap: space[4] },
});
