import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Data, Option, Stream } from 'effect';
import { AsyncResult, Atom } from 'effect/reactivity';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Waiting } from '../../design/busy';
import { space } from '../../design/space';
import { WorkRoom, WorkRow } from '../../design/squad';
import { Text } from '../../design/text';
import { appRuntime } from '../../runtime/runtime';
import { openSquadWork, type SquadWork, type WorkOf, workShown } from '../../services/squad-work';
import type { KeptSquad, Work } from '../../services/squads';
import { type Place, placeKey } from '../../services/workspace-list';
import { Section } from '../agents/section';
import { useClock } from '../clock';
import { unreadableItemText } from '../request-state/messages';
import { PartNotLoaded, PartNotUpdated, usePartState } from '../request-state/part-not-loaded';
import { isRefused } from '../request-state/refusal';
import { openPrompt } from '../session';
import { workRow, workText } from './messages';
import type { SquadsShown } from './view';

/** Whose work is read, equal by value so a re-render reads the same. */
class WorkKey extends Data.Class<WorkOf> {}

/** The read of one squad's work in one place. Leaving it unread stops its requests. */
const workOf = Atom.family((of: WorkKey) => appRuntime.atom(Stream.unwrap(openSquadWork(of))));

const unread: SquadWork = {
  loading: true,
  failure: Option.none(),
  heldUntil: Option.none(),
  isUnsupported: false,
  tryAgain: () => {},
};

interface WorkProps {
  readonly squad: KeptSquad;
  readonly shown: SquadsShown;
  /** Whether other parts of the page follow this one, which its first load must not move. */
  readonly isAboveMore: boolean;
}

/**
 * The issues of a squad that changed last. They are read when the page opens and kept with the squad, so they show at
 * once the next time, online or offline. They load, fail and are tried again by themselves, whatever the rest of the page
 * does, and are left out where the server has none to give this person.
 */
export const RecentWork = (props: WorkProps) => {
  const { ready } = props.shown;
  return ready === undefined ? null : <Read {...props} place={ready} />;
};

const Read = ({ squad, shown, isAboveMore, place }: WorkProps & { readonly place: Place }) => {
  const result = useAtomValue(
    workOf(new WorkKey({ place: placeKey(place), workspace: place.workspace, squad: squad.id })),
  );
  const prompt = useAtomSet(openPrompt);
  const now = useClock();
  const read = AsyncResult.isSuccess(result) ? result.value : unread;
  if (read.isUnsupported || isRefused(read.failure)) return null;
  return (
    <Section title={workText.title}>
      <WorkBody
        work={squad.work}
        read={read}
        now={now}
        isStale={shown.isStale}
        isAboveMore={isAboveMore}
        onSignInAgain={() => prompt()}
      />
    </Section>
  );
};

/** What stands under the heading, from what the phone holds and how the read of it goes. */
export const WorkBody = ({
  work,
  read: { loading, failure, heldUntil, tryAgain },
  now,
  isStale,
  isAboveMore,
  onSignInAgain,
}: {
  readonly work: Work | undefined;
  readonly read: SquadWork;
  readonly now: number;
  readonly isStale: boolean;
  readonly isAboveMore: boolean;
  readonly onSignInAgain: () => void;
}) => {
  const state = usePartState({ failure, loading });
  const isMissing = work === undefined;
  const firstLoads = isMissing && state === 'loading';
  // The room a first load took is kept once it ends, or what follows would move all the same.
  const [waited, setWaited] = useState(false);
  if (firstLoads && isAboveMore && !waited) setWaited(true);
  // A line that says why there is nothing, as offline, needs none.
  const keepsRoom = waited && (!isMissing || firstLoads || state === 'failed');

  const part = {
    failure,
    loading,
    texts: workText,
    heldUntil,
    onTryAgain: tryAgain,
    onSignInAgain,
  };
  const body = isMissing ? (
    <PartNotLoaded {...part} placeholder={<Waiting mode="line" text={workText.loading} />} />
  ) : (
    <View style={styles.body}>
      <Rows work={work} now={now} saved={isStale || Option.isSome(failure)} />
      {/* While the connection bar tells why, "last known" is all there is to add. */}
      {state === 'failed' ? <PartNotUpdated {...part} /> : null}
    </View>
  );
  return keepsRoom ? <WorkRoom rows={workShown}>{body}</WorkRoom> : body;
};

const Rows = ({
  work: { issues, unreadable },
  now,
  saved,
}: {
  readonly work: Work;
  readonly now: number;
  readonly saved: boolean;
}) => {
  if (issues.length === 0 && unreadable === 0)
    return <Text color="textSecondary">{workText.none}</Text>;
  return (
    <View testID="work rows">
      {issues.map((issue, index) => (
        <WorkRow
          key={issue.key}
          {...workRow(issue, now, saved)}
          last={index === issues.length - 1}
        />
      ))}
      {Array.from({ length: unreadable }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
        <Text key={index} style={styles.unreadable}>
          {unreadableItemText}
        </Text>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  body: { gap: space[2] },
  unreadable: { paddingVertical: space[3] },
});
