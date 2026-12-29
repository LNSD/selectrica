import { useAtomSet } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ChatId } from '../../client/chats';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { AgentMessageHead, MessageNote, PersonMessage } from '../../design/chat-message';
import { MarkdownBlock } from '../../design/markdown';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { Kept } from '../../services/agents';
import type { OpenChat } from '../../services/chat-page';
import type { ChatCopy } from '../../services/chats';
import type { PageLoad } from '../../services/page-load';
import type { ReadyList } from '../../services/workspace-list';
import { useClock } from '../clock';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { PartNotLoaded, PartNotUpdated } from '../request-state/part-not-loaded';
import { SavedDate } from '../request-state/saved-data';
import { ScreenScroll, ScreenTail } from '../screen-scroll';
import { openPrompt } from '../session';
import { SignedIn } from '../signed-in';
import { savedText } from '../workspace/messages';
import { useChosen } from '../workspace/page';
import { tryWorkspacesAgain } from '../workspace/view';
import { ChatAvatar } from './avatar';
import {
  backToChatsLabel,
  chatGoneText,
  earlierTexts,
  failedText,
  filesText,
  loadingChatsText,
  messageLine,
  messagesTexts,
  newerTexts,
  noMessages,
  noTextText,
  notLoadedText,
  showEarlierLabel,
  startText,
  unnamedAgent,
  unreadableText,
  untitled,
  wokenText,
  youText,
} from './messages';
import { type ChatPart, makeChatRows } from './rows';
import { useAgentOf, useChatsOf, useIsBeforePerson, useOpenChat, webLinks } from './view';

/** One conversation with an agent, to read only: it opens at its newest message, and is read once that shows. */
export default function Conversation({
  route,
}: StaticScreenProps<{ readonly conversation: string }>) {
  const id = ChatId.make(route.params.conversation);
  return <SignedIn>{({ notice }) => <Chosen id={id} notice={notice} />}</SignedIn>;
}

interface Shown {
  readonly id: ChatId;
  /** That the phone cannot read the sign-in; null when it can. */
  readonly notice: ReactNode;
}

/** Waits for the phone to say which workspace is chosen, whose conversation this is. */
const Chosen = ({ id, notice }: Shown) => {
  const { view, chosen } = useChosen();
  const { ready, stale, copy } = useChatsOf(chosen?.id);
  if (view === undefined) return <NothingYet />;
  if (Option.isNone(view.snapshot))
    return (
      <ScreenScroll>
        {notice}
        <ListNotLoaded
          of={view}
          tryAgain={tryWorkspacesAgain}
          loadingText={loadingChatsText}
          notLoadedText={notLoadedText}
        />
      </ScreenScroll>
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
      list={ready}
      isListStale={stale}
      copy={copy}
    />
  );
};

const nothing = () => {};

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
  list,
  isListStale,
  copy,
}: Shown & {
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
  const [rowsOf] = useState(makeChatRows);
  const rows = useMemo(
    () => (transcript === undefined ? [] : rowsOf(transcript)),
    [transcript, rowsOf],
  );
  const part = usePart(chat, chat?.tryAgain);

  // Told again after each load, for one the server did not take.
  const isSeen = useIsBeforePerson() && chat?.isCurrent === true;
  const loadedAt = transcript?.loadedAt;
  const seen = chat?.seen;
  useEffect(() => {
    if (isSeen && loadedAt !== undefined) seen?.();
  }, [isSeen, loadedAt, seen]);

  const drawRow = useCallback(
    (row: ChatPart) => <Row row={row} agent={agent} agentName={agentName} now={now} />,
    [agent, agentName, now],
  );

  if (chat?.isGone) return <Gone notice={notice} />;
  const top = (
    <>
      {notice}
      <View>
        <Text variant="headline" role="heading" numberOfLines={2}>
          {listed?.title || untitled}
        </Text>
        <Text variant="footnote" color="textSecondary">
          {agentName}
        </Text>
      </View>
    </>
  );
  if (chat === undefined || transcript === undefined)
    return (
      <ScreenScroll>
        {top}
        <PartNotLoaded
          {...part}
          texts={messagesTexts}
          placeholder={<Waiting mode="area" text={messagesTexts.loading} />}
        />
      </ScreenScroll>
    );
  return (
    <ScreenTail
      above={
        <View style={styles.above}>
          {top}
          <SavedDate
            stale={isListStale || !chat.isCurrent || Option.isSome(part.failure)}
            loadTime={savedText(transcript.loadedAt, now)}
            refreshing={part.loading}
          />
          <PartNotUpdated {...part} texts={newerTexts} />
        </View>
      }
      rows={rows}
      keyOf={keyOf}
      drawRow={drawRow}
      start={<Start chat={chat} isEmpty={rows.length === 0} />}
      onStart={
        Option.isSome(transcript.earlier) && Option.isNone(chat.earlier.failure)
          ? chat.showEarlier
          : undefined
      }
    />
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
}: {
  readonly row: ChatPart;
  readonly agent: Kept | undefined;
  readonly agentName: string;
  readonly now: number;
}) => {
  switch (row.kind) {
    case 'person':
      return (
        <PersonMessage
          line={messageLine(youText, row.of.at, now)}
          text={row.of.text === '' ? undefined : row.of.text}
        />
      );
    case 'head':
      return (
        <AgentMessageHead
          avatar={<ChatAvatar agent={agent} size="line" />}
          line={messageLine(agentName, row.of.at, now)}
        />
      );
    case 'block':
      return <MarkdownBlock block={row.block} links={webLinks} />;
    case 'files':
      return <MessageNote text={filesText(row.count)} />;
    case 'failed':
      return <MessageNote text={failedText(row.reason)} hasFailed />;
    case 'no-text':
      return <MessageNote text={noTextText} />;
    case 'wakeup':
      return <MessageNote text={wokenText(row.of.at, now)} />;
  }
};

/** In place of a conversation the person can no longer read. They go back when they choose. */
const Gone = ({ notice }: Pick<Shown, 'notice'>) => {
  const navigation = useNavigation();
  return (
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
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  above: { paddingHorizontal: space[4], paddingVertical: space[2], gap: space[2] },
  start: { textAlign: 'center' },
});
