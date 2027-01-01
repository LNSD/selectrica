import { StackActions, type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { View } from 'react-native';
import type { ChatId } from '../../client/chats';
import { Button } from '../../design/button';
import { CircleStop, Pencil } from '../../design/icons';
import { SheetRow } from '../../design/sheet-row';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { useToast } from '../../design/toast';
import type { ChatVerb } from '../../services/chat-actions';
import { closeLabel } from '../workspace/messages';
import { ChatSheet, LowOver, type SheetOf } from './chat-sheet';
import { useDo } from './do';
import {
  actionRunningText,
  chatActionLabel,
  deleteChatLabel,
  deleteText,
  deleteTitle,
  keepChatLabel,
  openChatLabel,
  stillWorkingHereText,
  stillWorkingText,
  stillWorkingTitle,
  stopReplyLabel,
  unnamedAgent,
  untitled,
} from './messages';
import { verbIcon } from './verb-icon';
import { stopOf, useOpenChat, useOutgoing } from './view';

/** What it shows: what can be done, the question before a deletion, or that the agent works and nothing was archived. */
type Step = 'choices' | 'delete' | 'working';

/**
 * What can be done to one conversation, the way that needs no swipe. It stays while the server answers, and names the
 * conversation it was opened for, whatever becomes of the list under it.
 */
export default function ChatMenu({
  route: {
    params: { conversation, opensAt, isInChat = false },
  },
}: StaticScreenProps<{
  readonly conversation: string;
  readonly opensAt?: Exclude<Step, 'choices'>;
  /** Whether it opens over the conversation itself, whose reply it can then stop. */
  readonly isInChat?: boolean;
}>) {
  return (
    <ChatSheet conversation={conversation}>
      {(of) => <Steps {...of} opensAt={opensAt ?? 'choices'} isInChat={isInChat} />}
    </ChatSheet>
  );
}

/** Stops the reply that runs, also while something is written in the field, whose button then sends. */
const StopRow = ({
  place,
  id,
  close,
}: Pick<SheetOf, 'place' | 'close'> & { readonly id: ChatId }) => {
  const stop = stopOf(useOpenChat(place, id), useOutgoing(place, id));
  if (stop === undefined) return null;
  return (
    <SheetRow
      icon={CircleStop}
      label={stopReplyLabel}
      disabled={!stop.isOn}
      onPress={() => {
        stop.onPress();
        close();
      }}
    />
  );
};

const Steps = ({
  place,
  chat,
  agent,
  close,
  isOpen,
  opensAt,
  isInChat,
}: SheetOf & { readonly opensAt: Step; readonly isInChat: boolean }) => {
  const navigation = useNavigation();
  const toast = useToast();
  const run = useDo(place);
  const [step, setStep] = useState(opensAt);
  const [running, setRunning] = useState<ChatVerb>();
  const { id, isPinned, isArchived } = chat;
  const title = chat.title || untitled;
  const agentName = agent?.name ?? unnamedAgent;
  const act = async (verb: ChatVerb) => {
    if (running !== undefined) return;
    setRunning(verb);
    const ended = await run(verb, id);
    if (ended !== 'working') return close();
    if (!isOpen())
      return toast(`${stillWorkingTitle(agentName)}. ${stillWorkingText}`, { kind: 'warning' });
    setRunning(undefined);
    setStep('working');
  };

  if (step === 'delete')
    return (
      <LowOver title={deleteTitle} about={title} onClose={close}>
        <Text variant="subhead">{deleteText}</Text>
        <Button
          kind="primary"
          label={deleteChatLabel}
          busy={running === 'delete'}
          taskText={actionRunningText.delete}
          onPress={() => void act('delete')}
        />
        <Button kind="secondary" label={keepChatLabel} onPress={close} />
      </LowOver>
    );
  if (step === 'working')
    return (
      <LowOver title={stillWorkingTitle(agentName)} about={title} onClose={close}>
        <Text variant="subhead">{isInChat ? stillWorkingHereText : stillWorkingText}</Text>
        {isInChat ? null : (
          <Button
            kind="primary"
            label={openChatLabel}
            onPress={() =>
              navigation.dispatch(StackActions.replace('Conversation', { conversation: id }))
            }
          />
        )}
        <Button kind="secondary" label={closeLabel} onPress={close} />
      </LowOver>
    );
  const row = (verb: ChatVerb) => ({
    icon: verbIcon[verb],
    label: chatActionLabel[verb],
    busyText: running === verb ? actionRunningText[verb] : undefined,
    disabled: running !== undefined && running !== verb,
    onPress: () => void act(verb),
  });
  return (
    <LowOver title={title} about={agentName} onClose={close}>
      <View style={{ marginHorizontal: -space[2] }}>
        {isInChat ? <StopRow place={place} id={id} close={close} /> : null}
        {isArchived ? (
          <>
            <SheetRow {...row('unarchive')} />
            <SheetRow isDanger {...row('delete')} onPress={() => setStep('delete')} />
          </>
        ) : (
          <>
            <SheetRow {...row(isPinned ? 'unpin' : 'pin')} />
            <SheetRow
              icon={Pencil}
              label={chatActionLabel.rename}
              disabled={running !== undefined}
              onPress={() =>
                navigation.dispatch(StackActions.replace('RenameChat', { conversation: id }))
              }
            />
            <SheetRow {...row('archive')} />
          </>
        )}
      </View>
    </LowOver>
  );
};
