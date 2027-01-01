import { useAtomSet } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { ChatId } from '../../client/chats';
import type { TaskId } from '../../client/tasks';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import {
  AgentMessageHead,
  MessageNote,
  PersonMessage,
  WaitingFoot,
} from '../../design/chat-message';
import { FollowUps } from '../../design/follow-ups';
import { MoreButton } from '../../design/icon-button';
import { imageBox } from '../../design/image-box';
import { TextAction } from '../../design/link';
import { MarkdownBlock, type Passage } from '../../design/markdown';
import { Message } from '../../design/message';
import { MessageFile, MessageImage } from '../../design/message-image';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { StepsNote } from '../../design/work-steps';
import type { Kept } from '../../services/agents';
import { isTakingOut, isUnderWay, sendName, type TakeOut } from '../../services/chat-drafts';
import { hasWork, type OpenChat, sendsTo } from '../../services/chat-page';
import { contentOf, quoteOf, type Source, writingOf } from '../../services/chat-quotes';
import type { Works } from '../../services/chat-steps';
import type { FollowUp } from '../../services/chat-transcripts';
import type { ChatCopy } from '../../services/chats';
import type { PageLoad } from '../../services/page-load';
import type { PlaceId, ReadyList } from '../../services/workspace-list';
import { useAttending } from '../actions/view';
import { useClock } from '../clock';
import { WithPill } from '../connection/layout';
import { useCopy } from '../diagnostics/copy';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { PartNotLoaded, PartNotUpdated } from '../request-state/part-not-loaded';
import { SavedDate } from '../request-state/saved-data';
import { ScreenScroll, ScreenTail } from '../screen-scroll';
import { openPrompt, useActiveUrl } from '../session';
import { SignedIn } from '../signed-in';
import { savedText } from '../workspace/messages';
import { useChosen, useContentWidth } from '../workspace/page';
import { tryWorkspacesAgain } from '../workspace/view';
import { ChatAvatar } from './avatar';
import { WithMessageField } from './composer';
import { useDo } from './do';
import { copyInMessage, shownOf } from './images';
import {
  actionRunningText,
  backToChatsLabel,
  chatActionLabel,
  chatGoneText,
  copyMessageLabel,
  deliveredText,
  earlierStepsLabel,
  earlierTexts,
  failedText,
  failedTitle,
  filesText,
  followUpsTitle,
  imageNotSentText,
  isArchivedText,
  keptWaitingText,
  lateSteerText,
  loadingChatsText,
  loadStepsLabel,
  messageCopiedText,
  messageLine,
  messagesTexts,
  moreName,
  newerTexts,
  newReplyLabel,
  noMessages,
  noReplyText,
  noReplyTitle,
  noTextText,
  notLoadedText,
  notStoppedText,
  openImageLabel,
  quoteLabel,
  removeWaitingLabel,
  returnedText,
  sendingLine,
  showEarlierLabel,
  startText,
  stepsFailedText,
  stepsNoteText,
  stoppedText,
  stoppedUnknownText,
  systemText,
  takeBackLabel,
  takeOutUnsureText,
  takingOutText,
  tooLateText,
  unknownKindText,
  unnamedAgent,
  unnamedFile,
  unnamedImage,
  unreadableText,
  unsentTitle,
  untitled,
  waitingText,
  wokenText,
  writeAgainLabel,
  youText,
} from './messages';
import { type ReferenceLinks, useReferences } from './references';
import { type ChatPart, makeChatRows, type Opened, repliesAfter } from './rows';
import {
  stopOf,
  useAgentOf,
  useChatsOf,
  useDraft,
  useImage,
  useIsBeforePerson,
  useOpenChat,
  useOutgoing,
  useTakeOut,
} from './view';
import { EarlierSteps, Work, WorkStep } from './work';

/** One conversation with an agent: it opens at its newest message, is read once that shows, and takes the next one. */
export default function Conversation({
  route,
}: StaticScreenProps<{
  readonly conversation: string;
  /** The row to bring into view, again for each object given. */
  readonly show?: { readonly key: string };
}>) {
  const { conversation, show } = route.params;
  const id = ChatId.make(conversation);
  return <SignedIn>{({ notice }) => <Chosen id={id} notice={notice} show={show} />}</SignedIn>;
}

interface Shown {
  readonly id: ChatId;
  /** That the phone cannot read the sign-in; null when it can. */
  readonly notice: ReactNode;
  readonly show?: { readonly key: string } | undefined;
}

/** Waits for the phone to say which workspace is chosen, whose conversation this is. */
const Chosen = ({ id, notice, show }: Shown) => {
  const { view, chosen } = useChosen();
  const { ready, stale, copy } = useChatsOf(chosen?.id);
  if (view === undefined) return <NothingYet />;
  if (Option.isNone(view.snapshot))
    return (
      <WithPill>
        <ScreenScroll>
          {notice}
          <ListNotLoaded
            of={view}
            tryAgain={tryWorkspacesAgain}
            loadingText={loadingChatsText}
            notLoadedText={notLoadedText}
          />
        </ScreenScroll>
      </WithPill>
    );
  // The account has no workspace any more.
  if (chosen === undefined) return <Gone notice={notice} />;
  if (ready === undefined) return <NothingYet />;
  // A page of its own for each conversation of each workspace, so nothing of one is ever drawn for another.
  return (
    <Page
      key={`${chosen.id}/${id}`}
      id={id}
      notice={notice}
      show={show}
      workspace={chosen}
      list={ready}
      isListStale={stale}
      copy={copy}
    />
  );
};

const nothing = () => {};
const noWorks: Works = new Map();

/** What the request states need of a part, whether or not it was read yet. */
const usePart = (part: PageLoad | undefined, onTryAgain: (() => void) | undefined) => {
  const prompt = useAtomSet(openPrompt);
  return {
    failure: part?.failure ?? Option.none(),
    loading: part?.loading ?? true,
    heldUntil: part?.heldUntil ?? Option.none(),
    onTryAgain: onTryAgain ?? nothing,
    onSignInAgain: () => prompt(),
  };
};

const Page = ({
  id,
  notice,
  show,
  workspace,
  list,
  isListStale,
  copy,
}: Shown & {
  readonly workspace: { readonly name: string; readonly slug: string };
  readonly list: ReadyList<ChatCopy>;
  readonly isListStale: boolean;
  readonly copy: ChatCopy | undefined;
}) => {
  const now = useClock();
  const chat = useOpenChat(list, id);
  const listed = copy?.chats.find((its) => its.id === id);
  const agent = useAgentOf(list.workspace)(listed?.agent);
  const agentName = agent?.name ?? unnamedAgent;
  const transcript = Option.getOrUndefined(chat?.transcript ?? Option.none());
  const outgoing = useOutgoing(list, id);
  const working = chat?.working ?? Option.none();
  const work = Option.getOrUndefined(working);
  const isWorking = hasWork({ working }, outgoing);
  const { draft, quote } = useDraft(list, id);
  const { isReturned } = draft;
  // What the field holds goes out as it is.
  const canQuote = draft.upload.is !== 'uploading';
  useAttending(sendName, { place: list, target: id });
  const stopState = Option.getOrUndefined(outgoing.stop)?.state;
  // Once the stop is taken that work is over, and the next history says whether more waits.
  const showsWork = isWorking && stopState?.status !== 'taken';
  const [rowsOf] = useState(makeChatRows);
  const [opened, setOpened] = useState<Opened>(new Map());
  const toggle = useCallback(
    (key: string, isOpen: boolean) => setOpened((all) => new Map(all).set(key, isOpen)),
    [],
  );
  const works = chat?.works ?? noWorks;
  const serverUrl = useActiveUrl();
  const rows = useMemo(
    () =>
      transcript === undefined
        ? []
        : rowsOf(transcript, outgoing, {
            isWorking: showsWork,
            isReturned,
            now: work,
            works,
            opened,
            serverUrl,
          }),
    [transcript, outgoing, showsWork, isReturned, work, works, opened, serverUrl, rowsOf],
  );
  const showSteps = chat?.showSteps;
  const { links, openReference } = useReferences(list, workspace);

  const navigation = useNavigation();
  const title = listed?.title || untitled;
  const isListed = listed !== undefined;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: isListed
        ? () => (
            <MoreButton
              name={moreName(title)}
              onPress={() => navigation.navigate('ChatMenu', { conversation: id, isInChat: true })}
            />
          )
        : undefined,
    });
  }, [navigation, isListed, title, id]);
  const onQuote = useCallback(
    (source: Source, { text, isCode }: Passage) => {
      const quoted = quoteOf(source, text, isCode);
      if (quoted === undefined) return;
      quote(quoted);
      navigation.navigate('Quote', { conversation: id, quote: quoted.id });
    },
    [quote, navigation, id],
  );

  const part = usePart(chat, chat?.tryAgain);

  // The list opens at its end, which reaches all there is; a reply that comes while the person is above it waits.
  const [reached, setReached] = useState<string>();
  const newReplies = useMemo(
    () => repliesAfter(transcript?.messages ?? [], reached),
    [transcript, reached],
  );
  const [nextReply] = newReplies;
  const newest = transcript?.messages.at(-1)?.id;
  // Told again after each load, for one the server did not take.
  const isSeen = useIsBeforePerson() && chat?.isCurrent === true && nextReply === undefined;
  const loadedAt = transcript?.loadedAt;
  const seen = chat?.seen;
  useEffect(() => {
    if (isSeen && loadedAt !== undefined && newest !== undefined) seen?.(newest);
  }, [isSeen, loadedAt, newest, seen]);

  const drawRow = useCallback(
    (row: ChatPart) => (
      <Row
        row={row}
        agent={agent}
        agentName={agentName}
        now={now}
        links={links}
        place={list}
        id={id}
        onToggle={toggle}
        onLoadSteps={showSteps}
        onQuote={canQuote ? onQuote : undefined}
      />
    ),
    [agent, agentName, now, links, list, id, toggle, showSteps, onQuote, canQuote],
  );

  if (chat?.isGone) return <Gone notice={notice} unsent={contentOf(draft)} />;
  const top = (
    <>
      {notice}
      <View>
        <Text variant="headline" role="heading" numberOfLines={2}>
          {title}
        </Text>
        <Text variant="footnote" color="textSecondary">
          {agentName}
        </Text>
      </View>
    </>
  );
  const isLoaded = chat !== undefined && transcript !== undefined;
  // One list whether or not the messages have loaded, so the field under it keeps the keyboard as they come.
  return (
    <WithMessageField
      place={list}
      id={id}
      sendsTo={
        showsWork ? sendsTo({ working, takesMore: chat?.takesMore === true }, outgoing) : 'start'
      }
      onPressReference={openReference}
      canSend={
        chat?.isCurrent === true &&
        Option.isNone(outgoing.sending) &&
        !Option.exists(outgoing.stop, isUnderWay)
      }
      stop={stopOf(chat, outgoing)}
      check={{ onPress: part.onTryAgain, isBusy: part.loading }}
      instead={listed?.isArchived ? <Archived place={list} id={id} /> : undefined}
      notStopped={stopState?.status === 'failed' ? notStoppedText(stopState.failure) : undefined}
    >
      <ScreenTail
        above={
          <View style={styles.above}>
            {top}
            {isLoaded ? (
              <>
                <SavedDate
                  stale={isListStale || !chat.isCurrent || Option.isSome(part.failure)}
                  loadTime={savedText(transcript.loadedAt, now)}
                  refreshing={part.loading}
                />
                <PartNotUpdated {...part} texts={newerTexts} />
              </>
            ) : (
              <PartNotLoaded
                {...part}
                texts={messagesTexts}
                placeholder={<Waiting mode="area" text={messagesTexts.loading} />}
              />
            )}
          </View>
        }
        rows={rows}
        keyOf={keyOf}
        drawRow={drawRow}
        goTo={show}
        awaited={newReplies}
        onReach={setReached}
        over={
          nextReply === undefined ? undefined : (
            <Button
              kind="secondary"
              label={newReplyLabel}
              onPress={() => navigation.setParams({ show: { key: nextReply } })}
            />
          )
        }
        start={isLoaded ? <Start chat={chat} isEmpty={rows.length === 0} /> : null}
        onStart={
          isLoaded && Option.isSome(transcript.earlier) && Option.isNone(chat.earlier.failure)
            ? chat.showEarlier
            : undefined
        }
      />
    </WithMessageField>
  );
};

/** In place of the field of an archived conversation, which the server takes no message for. */
const Archived = ({ place, id }: { readonly place: PlaceId; readonly id: ChatId }) => {
  const run = useDo(place);
  const [isBusy, setIsBusy] = useState(false);
  return (
    <>
      <Text variant="subhead">{isArchivedText}</Text>
      <Button
        kind="primary"
        label={chatActionLabel.unarchive}
        busy={isBusy}
        taskText={actionRunningText.unarchive}
        onPress={() => {
          setIsBusy(true);
          void run('unarchive', id).finally(() => setIsBusy(false));
        }}
      />
    </>
  );
};

const keyOf = ({ key }: ChatPart) => key;

/** Over the first message held: the way to those before it, or that there are none. */
const Start = ({ chat, isEmpty }: { readonly chat: OpenChat; readonly isEmpty: boolean }) => {
  const { transcript, earlier, showEarlier } = chat;
  const part = usePart(earlier, showEarlier);
  const { earlier: from, hasUnreadable } = Option.getOrThrow(transcript);
  const unreadable = hasUnreadable ? <MessageNote text={unreadableText} /> : null;
  if (Option.isNone(from))
    return (
      <>
        {isEmpty && hasUnreadable ? null : (
          <Text variant="footnote" color="textSecondary" style={styles.start}>
            {isEmpty ? noMessages : startText}
          </Text>
        )}
        {unreadable}
      </>
    );
  return (
    <>
      {part.loading || Option.isSome(part.failure) ? (
        <PartNotLoaded
          {...part}
          texts={earlierTexts}
          placeholder={<Waiting mode="line" text={earlierTexts.loading} />}
        />
      ) : (
        <Button kind="secondary" label={showEarlierLabel} onPress={showEarlier} />
      )}
      {unreadable}
    </>
  );
};

const Row = ({
  row,
  agent,
  agentName,
  now,
  links,
  place,
  id,
  onToggle,
  onLoadSteps,
  onQuote,
}: In & {
  readonly row: ChatPart;
  readonly agent: Kept | undefined;
  readonly agentName: string;
  readonly now: number;
  readonly links: ReferenceLinks;
  readonly onToggle: (key: string, isOpen: boolean) => void;
  readonly onLoadSteps: ((task: TaskId) => void) | undefined;
  readonly onQuote: ((source: Source, passage: Passage) => void) | undefined;
}) => {
  switch (row.kind) {
    case 'person':
      return <Said row={row} now={now} links={links} />;
    case 'head':
      return row.from === 'system' ? (
        <MessageNote text={messageLine(systemText, row.at, now)} />
      ) : (
        <AgentMessageHead
          avatar={<ChatAvatar agent={agent} size="line" />}
          line={messageLine(agentName, row.at, now)}
        />
      );
    case 'work':
      return (
        <Work
          part={row}
          agentName={agentName}
          onToggle={(key, isOpen) => {
            onToggle(key, isOpen);
            if (isOpen && row.reads !== undefined) onLoadSteps?.(row.reads);
          }}
        />
      );
    case 'earlier-steps':
      return (
        <EarlierSteps
          label={earlierStepsLabel(row.count)}
          onPress={() => onToggle(row.toggle, true)}
        />
      );
    case 'step':
      return <WorkStep part={row} onToggle={onToggle} />;
    case 'steps-note':
      return (
        <StepsNote
          kind={row.note === 'done' || row.note === 'private' ? row.note : 'plain'}
          text={stepsNoteText[row.note]}
        />
      );
    case 'steps-failed':
      return (
        <>
          <StepsNote kind="plain" text={stepsFailedText} />
          <TextAction label={loadStepsLabel} onPress={() => onLoadSteps?.(row.task)} />
        </>
      );
    case 'block':
      return <ReplyBlock row={row} links={links} onQuote={onQuote} />;
    case 'image':
      return <SentImage row={row} place={place} />;
    case 'file':
      return (
        <MessageFile
          name={row.name || unnamedFile}
          side={row.from === 'person' ? 'end' : 'start'}
        />
      );
    case 'files':
      return <MessageNote text={filesText(row.count)} />;
    case 'failed':
      return <Failed place={place} id={id} part={row} agentName={agentName} />;
    case 'waits':
      return <Waits place={place} id={id} row={row} />;
    case 'too-late':
      return <MessageNote text={tooLateText(agentName, row.to)} />;
    case 'returned':
      return <MessageNote text={returnedText(agentName)} />;
    case 'follow-ups':
      return <Suggested place={place} id={id} followUps={row.followUps} />;
    case 'no-reply':
      return (
        <View style={styles.card}>
          <Message kind="notice" title={noReplyTitle} body={noReplyText(agentName)} />
        </View>
      );
    case 'stopped':
      return <MessageNote text={row.isTextKnown ? stoppedText : stoppedUnknownText} />;
    case 'unknown-kind':
      return <MessageNote text={unknownKindText} />;
    case 'image-not-sent':
      return <MessageNote text={imageNotSentText} />;
    case 'no-text':
      return <MessageNote text={noTextText} />;
    case 'wakeup':
      return <MessageNote text={wokenText(row.at, now)} />;
  }
};

/** What the person wrote, with the passages they quoted in it apart from their own words. */
const Said = ({
  row,
  now,
  links,
}: {
  readonly row: Extract<ChatPart, { kind: 'person' }>;
  readonly now: number;
  readonly links: ReferenceLinks;
}) => {
  const { text, id } = row.of;
  const said = useMemo(() => writingOf(text, id), [text, id]);
  return (
    <PersonMessage
      line={personLine(row, now)}
      text={said.text === '' ? undefined : said.text}
      quotes={said.quotes}
      isWaiting={row.delivery === 'waiting'}
      nameOf={links.nameOf}
    />
  );
};

/** An image of a message, in the room it takes whether or not it is there yet. */
const SentImage = ({
  row: { image, name, from },
  place,
}: {
  readonly row: Extract<ChatPart, { kind: 'image' }>;
  readonly place: PlaceId;
}) => {
  const navigation = useNavigation();
  const isPersons = from === 'person';
  // A person's message leaves the start of its lines free.
  const width = useContentWidth() - (isPersons ? space[8] : 0);
  const { height: screenHeight } = useWindowDimensions();
  const { now, loadAgain } = useImage(place, image.id, copyInMessage(image));
  const [isBroken, setIsBroken] = useState(false);
  return (
    <MessageImage
      {...imageBox(image.size, { width, screenHeight })}
      name={name || unnamedImage}
      openLabel={openImageLabel(name)}
      shown={shownOf(now, { isBroken, loadAgain })}
      side={isPersons ? 'end' : 'start'}
      onOpen={() => navigation.navigate('ChatImage', { image, name })}
      onBroken={() => setIsBroken(true)}
    />
  );
};

/** One block of a reply. The words of one still being written cannot be selected, as they change. */
const ReplyBlock = ({
  row: { block, isWhole, source },
  links,
  onQuote,
}: {
  readonly row: Extract<ChatPart, { kind: 'block' }>;
  readonly links: ReferenceLinks;
  /** Undefined while nothing can be added to the field. */
  readonly onQuote: ((source: Source, passage: Passage) => void) | undefined;
}) => {
  const quoting = useMemo(
    () =>
      source &&
      onQuote && {
        label: quoteLabel,
        onQuote: (passage: Passage) => onQuote(source, passage),
      },
    [source, onQuote],
  );
  return <MarkdownBlock block={block} links={links} selects={isWhole} quoting={quoting} />;
};

/** Whose message field it is. */
interface In {
  readonly place: PlaceId;
  readonly id: ChatId;
}

/** Why a reply failed. Its action gives the person their message back, before anything they have written since. */
const Failed = ({
  place,
  id,
  part: { reason, again },
  agentName,
}: In & { readonly part: Extract<ChatPart, { kind: 'failed' }>; readonly agentName: string }) => {
  const {
    draft: { isAvailable, upload },
    writeAgain,
  } = useDraft(place, id);
  return (
    <View style={styles.card}>
      <Message
        kind="error"
        title={failedTitle(agentName)}
        body={failedText(reason)}
        actions={
          again === undefined ? undefined : (
            <Button
              kind="secondary"
              label={writeAgainLabel}
              onPress={() => writeAgain(again)}
              disabled={!isAvailable || upload.is === 'uploading'}
            />
          )
        }
      />
    </View>
  );
};

/** What the person may write next, for as long as they have written nothing. */
const Suggested = ({
  place,
  id,
  followUps,
}: In & { readonly followUps: ReadonlyArray<FollowUp> }) => {
  const {
    draft: { text, quotes, isAvailable },
    write,
  } = useDraft(place, id);
  if (!isAvailable || text.trim() !== '' || quotes.length > 0) return null;
  return (
    <FollowUps
      title={followUpsTitle}
      labels={followUps.map(({ label }) => label)}
      onChoose={(index) => {
        const chosen = followUps[index];
        if (chosen !== undefined) write(chosen.prompt);
      }}
    />
  );
};

const personLine = ({ of, delivery }: Extract<ChatPart, { kind: 'person' }>, now: number) => {
  if (delivery === 'sending') return sendingLine;
  const line = messageLine(youText, of.at, now);
  if (delivery === undefined) return line;
  return `${line} · ${delivery === 'waiting' ? waitingText : deliveredText}`;
};

/** What the person can do to a message of theirs that waits, and why it waits still. */
const Waits = ({
  place,
  id,
  row: { message, isKnown, takeOut, isLateSteer },
}: In & { readonly row: Extract<ChatPart, { kind: 'waits' }> }) => {
  const {
    draft: { isAvailable, upload },
  } = useDraft(place, id);
  const ask = useTakeOut(place, id);
  const isOff = !isKnown || isTakingOut(takeOut);
  return (
    <WaitingFoot
      note={
        takeOut === undefined ? (isLateSteer ? lateSteerText : undefined) : takeOutText(takeOut)
      }
      actions={[
        {
          label: takeBackLabel,
          onPress: () => ask(message, 'edit'),
          // What goes out with an image is what the person sent.
          disabled: isOff || !isAvailable || upload.is === 'uploading',
        },
        { label: removeWaitingLabel, onPress: () => ask(message, 'remove'), disabled: isOff },
      ]}
    />
  );
};

const takeOutText = ({ to, state }: TakeOut) => {
  switch (state.status) {
    case 'asked':
      return takingOutText[to];
    case 'unsure':
      return takeOutUnsureText(to);
    case 'kept':
      return keptWaitingText(to, state);
    case 'too-late':
      return undefined;
  }
};

/**
 * In place of a conversation the person can no longer read, with what they had written and not sent. They go back when
 * they choose.
 */
const Gone = ({
  notice,
  unsent = '',
}: Pick<Shown, 'notice'> & { readonly unsent?: string | undefined }) => {
  const navigation = useNavigation();
  const copy = useCopy();
  return (
    <WithPill>
      <ScreenScroll>
        {notice}
        <View role="alert">
          <Message
            kind="notice"
            title={chatGoneText}
            actions={
              <Button
                kind="secondary"
                label={backToChatsLabel}
                onPress={() => navigation.navigate('Places', { screen: 'Chats' }, { pop: true })}
              />
            }
          />
        </View>
        {unsent.trim() === '' ? null : (
          <>
            <Text variant="headline" role="heading">
              {unsentTitle}
            </Text>
            <Text selectable>{unsent}</Text>
            <Button
              kind="secondary"
              label={copyMessageLabel}
              onPress={() => void copy(unsent, messageCopiedText)}
            />
          </>
        )}
      </ScreenScroll>
    </WithPill>
  );
};

const styles = StyleSheet.create({
  above: { paddingHorizontal: space[4], paddingVertical: space[2], gap: space[2] },
  start: { textAlign: 'center' },
  card: { paddingTop: space[2] },
});
