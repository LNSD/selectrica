import { StackActions, useIsFocused, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AgentId } from '../../client/agents';
import { ChoiceChips } from '../../design/choice-chips';
import { ChoicePill } from '../../design/choice-pill';
import { MenuScrim } from '../../design/menu-card';
import { Message } from '../../design/message';
import { Sheet } from '../../design/sheet';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { Copy as Agents, Kept } from '../../services/agents';
import { activeChats, type KeptChat } from '../../services/chats';
import { startName, startTarget, type Unstarted } from '../../services/new-chat';
import type { ReadyList } from '../../services/workspace-list';
import { sendAgainLabel } from '../actions/messages';
import { useAttending } from '../actions/view';
import { useAgentPicture } from '../agents/avatar';
import { loadingAgentsText, noAgents, notLoadedText } from '../agents/messages';
import { refreshAgents, useAgentsOf } from '../agents/view';
import { cannotRun } from '../agents/word';
import { useClose } from '../close';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { SignedIn } from '../signed-in';
import { closeLabel } from '../workspace/messages';
import { useChosen } from '../workspace/page';
import { AtBottom, lowWindow, problemOf } from './composer';
import { DraftImageCard, imageHint, withImageProblem } from './draft-image';
import {
  agentStandingText,
  chatWithLabel,
  chooseAgentText,
  messageLabel,
  messageToLabel,
  newChatTitle,
  notStartedText,
  openChatsLabel,
  startingText,
  undoLabel,
  wasStartedLabel,
} from './messages';
import { useNewChat } from './new-chat-view';
import { useChatsOf } from './view';

/**
 * A new conversation (adr-017 decision 5): whom it is with and its first message, on a sheet over the place it was opened
 * from. Closed, it leaves nothing on the server, as the conversation is made when the message is sent, and keeps what was
 * written. Once started, the conversation takes its place, so Back leads to where the person came from.
 */
export default function NewChat() {
  return <SignedIn>{({ notice }) => <Chosen notice={notice} />}</SignedIn>;
}

const Chosen = ({ notice }: { readonly notice: ReactNode }) => {
  const { view, chosen } = useChosen();
  const { ready } = useAgentsOf(chosen?.id);
  if (view === undefined) return <NothingYet />;
  // The places say why there is none.
  if (chosen === undefined) return <Replace to="Places" />;
  if (ready === undefined) return <NothingYet />;
  return <InWorkspace key={chosen.id} list={ready} notice={notice} />;
};

interface Shown {
  readonly list: ReadyList<Agents>;
  /** That the phone cannot read the sign-in; null when it can. */
  readonly notice: ReactNode;
}

const InWorkspace = ({ list, notice }: Shown) => {
  const { unstarted, ...change } = useNewChat(list);
  return unstarted === undefined ? (
    <NothingYet />
  ) : (
    <OnSheet list={list} notice={notice} unstarted={unstarted} change={change} />
  );
};

const OnSheet = ({
  list,
  notice,
  unstarted,
  change: {
    choose,
    write,
    pickImage,
    removeImage,
    cancelUpload,
    start,
    startChecked,
    confirm,
    undoConfirm,
  },
}: Shown & {
  readonly unstarted: Unstarted;
  readonly change: Omit<ReturnType<typeof useNewChat>, 'unstarted'>;
}) => {
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const close = useClose();
  const { top, left, right } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const isLow = height < lowWindow;

  // One started before this sheet opened is not for it to show.
  const { started } = unstarted;
  const [startedBefore] = useState(started);
  useEffect(() => {
    if (started === undefined || started === startedBefore || !isFocused) return;
    navigation.dispatch(StackActions.replace('Conversation', { conversation: started }));
  }, [started, startedBefore, isFocused, navigation]);

  const copy = Option.getOrUndefined(list.copy);
  const suggested = useSuggested(list);
  const agent = copy?.agents.find(({ id }) => id === (unstarted.agent ?? suggested));
  const { standing, text, image, upload, isAvailable } = unstarted;
  const isEmpty = text.trim() === '';
  const isStarting = standing.is === 'running';
  const isUploading = upload.is === 'uploading';
  const isHeld = isStarting || isUploading || !isAvailable;
  const send = () => {
    if (agent !== undefined) start(agent.id);
  };
  useAttending(startName, { place: list, target: startTarget });
  const wrong = withImageProblem(
    upload,
    send,
    problemOf(text, standing, notStartedText, {
      look: {
        label: openChatsLabel,
        onPress: () => navigation.navigate('Places', { screen: 'Chats' }, { pop: true }),
      },
      taken: { label: wasStartedLabel, onPress: confirm },
      again: {
        label: sendAgainLabel,
        onPress: () => {
          if (agent !== undefined) startChecked(agent.id);
        },
      },
      undo: { label: undoLabel, onPress: undoConfirm },
    }),
  );

  return (
    <View style={styles.screen}>
      <MenuScrim name={closeLabel} onPress={close} />
      <View style={[styles.sheet, { paddingTop: top + space[isLow ? 1 : 3] }]}>
        <Sheet title={newChatTitle} edges={{ left, right }} onClose={close}>
          <AtBottom
            label={agent === undefined ? messageLabel : messageToLabel(agent.name)}
            text={text}
            onChangeText={write}
            onSend={send}
            canSend={agent !== undefined && !cannotRun(agent) && !isHeld}
            hint={isStarting ? startingText : imageHint(image, text)}
            wrong={wrong}
            image={
              image && (
                <DraftImageCard
                  place={list}
                  image={image}
                  upload={upload}
                  disabled={isStarting || !isAvailable}
                  removeImage={removeImage}
                  cancelUpload={cancelUpload}
                />
              )
            }
            addImage={image === undefined ? { onPress: pickImage, isOn: !isHeld } : undefined}
            isEmpty={isEmpty}
            isReady={!isEmpty}
            disabled={isHeld}
            autoFocus
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={styles.scroll}
              contentContainerStyle={[
                styles.content,
                { paddingLeft: left + space[4], paddingRight: right + space[4] },
              ]}
            >
              {notice}
              <ChooseAgent list={list} agent={agent} disabled={isHeld} onChoose={choose} />
            </ScrollView>
          </AtBottom>
        </Sheet>
      </View>
    </View>
  );
};

/** Who the conversation is with, or why nobody can be chosen, and whether the one chosen can answer. */
const ChooseAgent = ({
  list,
  agent: chosen,
  disabled,
  onChoose,
}: {
  readonly list: ReadyList<Agents>;
  readonly agent: Kept | undefined;
  readonly disabled: boolean;
  readonly onChoose: (agent: AgentId) => void;
}) => {
  const agents = Option.getOrUndefined(list.copy)?.agents;
  const pictureOf = useAgentPicture();
  if (agents === undefined)
    return (
      <ListNotLoaded
        of={list}
        tryAgain={refreshAgents}
        loadingText={loadingAgentsText}
        notLoadedText={notLoadedText}
      />
    );
  if (agents.length === 0)
    return <Message kind="notice" title={noAgents.title} body={noAgents.body} />;
  return (
    <>
      <ChoiceChips label={chatWithLabel} ofPills>
        {agents.map((agent) => (
          <ChoicePill
            key={agent.id}
            label={agent.name}
            agent={pictureOf(agent)}
            chosen={agent.id === chosen?.id}
            disabled={disabled}
            onChoose={() => onChoose(agent.id)}
          />
        ))}
      </ChoiceChips>
      <Text variant="subhead" color="textSecondary">
        {chosen === undefined ? chooseAgentText : agentStandingText(chosen)}
      </Text>
    </>
  );
};

/**
 * The agent chosen for the person as the sheet opens: the one they last had a conversation with, or the only one. It stays
 * the same while the sheet is open, so a message never goes to another than the one read above it.
 */
const useSuggested = (list: ReadyList<Agents>) => {
  const { copy: chats } = useChatsOf(list.workspace);
  const [suggested] = useState(() => {
    const agents = Option.match(list.copy, { onNone: () => [], onSome: ({ agents }) => agents });
    // A pinned one is first in the list however long ago it was used.
    const last = (chats === undefined ? [] : activeChats(chats)).reduce<KeptChat | undefined>(
      (latest, chat) => ((chat.activeAt ?? 0) > (latest?.activeAt ?? -1) ? chat : latest),
      undefined,
    )?.agent;
    if (agents.some(({ id }) => id === last)) return last;
    return agents.length === 1 ? agents[0]?.id : undefined;
  });
  return suggested;
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  sheet: { flex: 1, pointerEvents: 'box-none' },
  scroll: { flex: 1 },
  content: { gap: space[3], paddingVertical: space[2] },
});
