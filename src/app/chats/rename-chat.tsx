import type { StaticScreenProps } from '@react-navigation/native';
import { Effect } from 'effect';
import { useEffect, useRef } from 'react';
import { longestTitle } from '../../client/chats';
import { TextField } from '../../design/text-field';
import { appRuntime } from '../../runtime/runtime';
import { ChatActions, titleLength } from '../../services/chat-actions';
import { ActionButton, ActionStanding } from '../actions/standing';
import { actionAtoms, useAction } from '../actions/view';
import { ChatSheet, LowOver, type SheetOf } from './chat-sheet';
import {
  noTitleText,
  renameTitle,
  saveTitleLabel,
  savingTitleText,
  titleLabel,
  titleTooLongText,
  unnamedAgent,
} from './messages';

const renameAtoms = actionAtoms(appRuntime.atom(Effect.map(ChatActions, ({ rename }) => rename)));

/** Another title for one conversation. It closes once the server took it, and keeps what was typed until then. */
export default function RenameChat({
  route: { params },
}: StaticScreenProps<{ readonly conversation: string }>) {
  return <ChatSheet {...params}>{(of) => <Form {...of} />}</ChatSheet>;
}

const Form = ({ place, chat, agent, close }: SheetOf) => {
  const action = useAction(renameAtoms, place, chat.id);
  const standing = action?.standing.is;
  const wasRunning = useRef(false);
  useEffect(() => {
    if ((wasRunning.current && standing === 'idle') || standing === 'settled') close();
    wasRunning.current = standing === 'running';
  }, [standing, close]);
  // What was typed and never sent does not come back as the title the next time. What failed does.
  const drop = useRef(() => {});
  drop.current = () => {
    if (standing === 'idle' || standing === 'settled') action?.write(undefined);
  };
  useEffect(() => () => drop.current(), []);
  if (action === undefined) return null;
  const { input, write, start, startChecked, settle } = action;
  const shown = input ?? chat.title;
  const length = titleLength(shown);
  const error =
    length > longestTitle
      ? titleTooLongText(longestTitle, length)
      : input !== undefined && length === 0
        ? noTitleText
        : undefined;
  const save = () => {
    // The title it has already needs no change.
    if (input === undefined || input.trim() === chat.title) close();
    else if (error === undefined) start();
  };
  return (
    <LowOver title={renameTitle} about={agent?.name ?? unnamedAgent} onClose={close}>
      <TextField
        label={titleLabel}
        initialValue={shown}
        onChangeText={write}
        onSubmitEditing={save}
        returnKeyType="done"
        disabled={standing === 'running'}
        autoFocus
        disableFullscreenUI
        {...(error !== undefined && { error })}
      />
      <ActionStanding standing={action.standing} onSendAgain={startChecked} onSaved={settle} />
      <ActionButton
        label={saveTitleLabel}
        runningText={savingTitleText}
        isRunning={standing === 'running'}
        onPress={save}
      />
    </LowOver>
  );
};
