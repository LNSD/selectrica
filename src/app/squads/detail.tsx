import { useAtomSet } from '@effect/atom-react';
import {
  StackActions,
  type StaticScreenProps,
  useIsFocused,
  useNavigation,
} from '@react-navigation/native';
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { DatedLine } from '../../design/dated-line';
import { TextAction } from '../../design/link';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { HandoffCard, SquadHeading } from '../../design/squad';
import { Text } from '../../design/text';
import { startOf } from '../../design/text-start';
import { partGap, partWidths } from '../../design/tile-layout';
import { currentRoster, type KeptSquad, type SquadCopy } from '../../services/squads';
import { SavedCopyLine } from '../agents/saved-copy';
import { Section } from '../agents/section';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { refreshingText, unreadableItemText } from '../request-state/messages';
import { ScreenRetry } from '../request-state/request-view';
import { SignedIn } from '../signed-in';
import { HomeView } from '../workspace/home-view';
import { loadedText } from '../workspace/messages';
import { useContentWidth } from '../workspace/page';
import { underTeamViews } from '../workspace/under';
import { SquadAvatar } from './avatar';
import { Member } from './member';
import {
  aboutText,
  backToSquadsLabel,
  handoffText,
  loadingSquadsText,
  notLoadedText,
  pageText,
  squadGoneText,
  squadUnreadableText,
} from './messages';
import { membersNow, sizeOf } from './now';
import {
  refreshSquads,
  type SquadsShown,
  usePullToRefresh,
  useReadOnOpening,
  useSquads,
} from './view';
import { RecentWork } from './work';

/**
 * One squad, to read only (prd-007, "See which squad needs you"): who is in it and what each member does now, what it
 * worked on last, how work moves in it, and its instructions. It opens from the phone's copies, with no wait, online or offline.
 */
export default function SquadDetail({ route }: StaticScreenProps<{ readonly squad: string }>) {
  const refreshControl = usePullToRefresh();
  useReadOnOpening();
  return (
    <SignedIn>
      {({ notice, now }) => (
        <HomeView under={underTeamViews} notice={notice} refreshControl={refreshControl}>
          {({ id }) => <Chosen workspace={id} squad={route.params.squad} now={now} />}
        </HomeView>
      )}
    </SignedIn>
  );
}

interface Shown {
  readonly workspace: WorkspaceId;
  readonly squad: string;
  readonly now: number;
}

/** The squad belongs to the workspace it was opened in: another one chosen in the bar shows its own squads instead. */
const Chosen = (shown: Shown) => {
  const { workspace } = shown;
  const [openedIn] = useState(workspace);
  const navigation = useNavigation();
  const focused = useIsFocused();
  const left = workspace !== openedIn;
  useEffect(() => {
    if (left && focused) navigation.dispatch(StackActions.popTo('Squads'));
  }, [left, focused, navigation]);
  return left ? null : <Page {...shown} />;
};

const Page = ({ workspace, squad: id, now }: Shown) => {
  const shown = useSquads(workspace);
  const { ready, copy } = shown;
  const squad = copy?.squads.find((listed) => listed.id === id);
  // Whether the list ever had it here: one that never did may still come with the list that loads.
  const [wasListed, setWasListed] = useState(false);
  if (squad !== undefined && !wasListed) setWasListed(true);
  if (!shown.isRead || ready === undefined) return <NothingYet />;
  if (squad !== undefined && copy !== undefined)
    return <Parts squad={squad} copy={copy} shown={shown} now={now} />;
  if (copy === undefined || (!wasListed && ready.refreshing))
    return (
      <ListNotLoaded
        of={ready}
        tryAgain={refreshSquads}
        loadingText={loadingSquadsText}
        notLoadedText={notLoadedText}
      />
    );
  return <Gone unreadable={copy.unreadable > 0} />;
};

interface PartProps {
  readonly squad: KeptSquad;
  readonly copy: SquadCopy;
  readonly shown: SquadsShown;
  readonly now: number;
}

/** The parts one under the other, or the members and their work beside the rest where Team home has room for two columns too. */
const Parts = ({ squad, copy, shown, now }: PartProps) => {
  const width = useContentWidth();
  const { fontScale } = useWindowDimensions();
  // Kept here, so that turning the phone does not close them again.
  const [all, setAll] = useState(false);
  const widths = partWidths({ width, fontScale });
  const description = squad.description?.trim();
  const leader = shown.leaderOf(squad);

  const head = (
    <View style={styles.head}>
      <SquadHeading
        title={squad.name}
        lead={<SquadAvatar squad={squad} size="detail" />}
        about={aboutText(leader, sizeOf(squad, copy))}
      />
      {description ? <Text variant="subhead">{description}</Text> : null}
      <SavedCopyLine lists={shown.lists} now={now} />
    </View>
  );
  const members = <Members squad={squad} copy={copy} shown={shown} now={now} />;
  const work = <RecentWork squad={squad} shown={shown} isAboveMore={widths === undefined} />;
  const rest = (
    <>
      <Section title={pageText.handoff}>
        <HandoffCard {...handoffText(squad.handoff, leader ?? undefined)} />
      </Section>
      <Section title={pageText.instructions}>
        <Instructions of={squad.instructions} all={all} onShowAll={() => setAll(true)} />
      </Section>
    </>
  );
  if (widths === undefined)
    return (
      <View testID="squad-page" style={styles.column}>
        {head}
        {members}
        {work}
        {rest}
      </View>
    );
  return (
    <View testID="squad-page" style={styles.beside}>
      <View testID="squad-left" style={[styles.column, { width: widths.menu }]}>
        {head}
        {rest}
      </View>
      <View testID="squad-right" style={[styles.column, { width: widths.summary }]}>
        {members}
        {work}
      </View>
    </View>
  );
};

const Members = ({ squad, copy, shown, now }: PartProps) => {
  const { roster } = squad;
  const busy = shown.ready?.refreshing === true;
  const refresh = useAtomSet(refreshSquads);
  const content = (): ReactNode => {
    if (roster === undefined)
      return (
        <>
          <Text color="textSecondary">{pageText.membersFailed}</Text>
          <ScreenRetry onPress={() => refresh()} busy={busy} taskText={loadingSquadsText} />
        </>
      );
    if (roster.members.length === 0 && roster.unreadable === 0)
      return <Text color="textSecondary">{pageText.noMembers}</Text>;
    const members = membersNow(roster.members, squad.leader, shown.now);
    return (
      <View>
        {members.map((member, index) => (
          <Member
            key={`${member.kind} ${member.id}`}
            member={member}
            shown={shown}
            last={index === members.length - 1}
          />
        ))}
        {Array.from({ length: roster.unreadable }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
          <Text key={index} style={styles.unreadable}>
            {unreadableItemText}
          </Text>
        ))}
      </View>
    );
  };
  return (
    <Section title={pageText.members} aside={sizeOf(squad, copy)}>
      {roster === undefined || currentRoster(squad, copy) !== undefined ? null : (
        <View style={styles.stale}>
          <Text variant="subhead" color="textSecondary">
            {pageText.membersStale}
          </Text>
          <DatedLine
            loadTime={loadedText(roster.loadedAt, now)}
            refreshing={busy}
            taskText={refreshingText}
          />
        </View>
      )}
      {content()}
    </Section>
  );
};

/** How many lines of the instructions show before "Show all". */
const instructionLines = 6;

const Instructions = ({
  of,
  all,
  onShowAll,
}: {
  readonly of: KeptSquad['instructions'];
  readonly all: boolean;
  readonly onShowAll: () => void;
}) => {
  if (of !== undefined && typeof of !== 'string')
    return <Text color="textSecondary">{pageText.leftOut}</Text>;
  const text = (of ?? '').trim();
  if (text === '') return <Text color="textSecondary">{pageText.noInstructions}</Text>;
  const start = all ? undefined : startOf(text, instructionLines);
  return (
    <>
      <Text numberOfLines={start?.lines}>{start?.text ?? text}</Text>
      {start === undefined ? null : <TextAction label={pageText.showAll} onPress={onShowAll} />}
    </>
  );
};

/** In place of a squad the list no longer has, or may have in a form the app could not read. The person goes back. */
const Gone = ({ unreadable }: { readonly unreadable: boolean }) => {
  const navigation = useNavigation();
  return (
    <View role="alert">
      <Message
        kind="notice"
        title={unreadable ? squadUnreadableText : squadGoneText}
        actions={
          <Button
            kind="secondary"
            label={backToSquadsLabel}
            onPress={() => navigation.dispatch(StackActions.popTo('Squads'))}
          />
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  column: { gap: space[4] },
  beside: { flexDirection: 'row', alignItems: 'flex-start', gap: partGap },
  head: { gap: space[3] },
  stale: { gap: space[1] },
  unreadable: { paddingVertical: space[3] },
});
