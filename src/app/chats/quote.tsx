import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatId } from '../../client/chats';
import { Button } from '../../design/button';
import { MenuScrim } from '../../design/menu-card';
import { Quoted } from '../../design/quote';
import { LowSheet, shrinksFirst } from '../../design/sheet';
import { space } from '../../design/space';
import { useLineHeight } from '../../design/text';
import { TextField } from '../../design/text-field';
import type { ChatCopy } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useClock } from '../clock';
import { useClose } from '../close';
import { useCoveredHeight } from '../covered-height';
import { SignedIn } from '../signed-in';
import { closeLabel } from '../workspace/messages';
import { useChosen } from '../workspace/page';
import {
  noteDoneLabel,
  noteLabel,
  quoteFromText,
  quoteTitle,
  removeQuoteLabel,
  showInChatLabel,
  unnamedAgent,
} from './messages';
import { rowOf } from './rows';
import { useAgentOf, useChatsOf, useDraft, useOpenChat } from './view';

/** How many lines of a passage show at once. The half one says that there are more. */
const passageLines = 4.5;

/**
 * One passage quoted in the message field of a conversation, over that conversation: its note, the way to where it is
 * from, and its removal. The note is kept as it is typed, so closing the sheet loses nothing, and nothing here sends.
 */
export default function QuoteSheet({
  route: {
    params: { conversation, quote },
  },
}: StaticScreenProps<{ readonly conversation: string; readonly quote: string }>) {
  return <SignedIn>{() => <Chosen id={ChatId.make(conversation)} quote={quote} />}</SignedIn>;
}

interface Shown {
  readonly id: ChatId;
  readonly quote: string;
}

const Chosen = ({ id, quote }: Shown) => {
  const { chosen } = useChosen();
  const { ready, copy } = useChatsOf(chosen?.id);
  return ready === undefined ? null : <OnSheet id={id} quote={quote} list={ready} copy={copy} />;
};

const OnSheet = ({
  id,
  quote: name,
  list,
  copy,
}: Shown & { readonly list: ReadyList<ChatCopy>; readonly copy: ChatCopy | undefined }) => {
  const navigation = useNavigation();
  const close = useClose();
  const now = useClock();
  const { top, bottom, left, right } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  const { height } = useWindowDimensions();
  const lineHeight = useLineHeight();
  const {
    draft: { quotes },
    noteQuote,
    removeQuote,
  } = useDraft(list, id);
  const chat = useOpenChat(list, id);
  const agent = useAgentOf(list.workspace)(copy?.chats.find((its) => its.id === id)?.agent);
  const at = quotes.findIndex((its) => its.id === name);
  const quote = quotes[at];

  // It went with the draft, as when the account was signed out.
  const isGone = quote === undefined;
  useEffect(() => {
    if (isGone && navigation.isFocused()) navigation.goBack();
  }, [isGone, navigation]);
  if (quote === undefined) return null;

  const { excerpt, isCode, note, source } = quote;
  const isTyping = covered > bottom;
  // The passage can be from messages that are not loaded, as after a restart.
  const isSourceThere =
    source !== undefined &&
    Option.exists(chat?.transcript ?? Option.none(), ({ messages }) =>
      messages.some((message) => message.id === source.message),
    );
  const isLow = height - covered < 480;
  return (
    <View style={[styles.screen, { paddingTop: top + space[2] }]}>
      <MenuScrim name={closeLabel} onPress={close} />
      <LowSheet
        title={quoteTitle(at + 1, quotes.length)}
        about={
          isLow && isTyping
            ? undefined
            : quoteFromText(agent?.name ?? unnamedAgent, source?.at, now)
        }
        edges={{ bottom: covered, left, right }}
        onClose={close}
      >
        <ScrollView
          persistentScrollbar
          style={[
            shrinksFirst,
            styles.passage,
            {
              minHeight: lineHeight(isCode ? 'code' : 'subhead'),
              maxHeight: passageLines * lineHeight(isCode ? 'code' : 'subhead'),
            },
          ]}
        >
          <Quoted text={excerpt} isCode={isCode} />
        </ScrollView>
        <Note labelHidden={isLow} note={note} onChange={(text) => noteQuote(name, text)} />
        {isSourceThere && !isTyping ? (
          <Button
            kind="secondary"
            label={showInChatLabel}
            onPress={() =>
              navigation.navigate(
                'Conversation',
                { conversation: id, show: { key: rowOf(source.message, source.block) } },
                { pop: true },
              )
            }
          />
        ) : null}
        <View style={styles.actions}>
          <View style={styles.half}>
            <Button
              kind="secondary"
              label={removeQuoteLabel}
              onPress={() => {
                close();
                removeQuote(name);
              }}
            />
          </View>
          <View style={styles.half}>
            <Button kind="primary" label={noteDoneLabel} onPress={close} />
          </View>
        </View>
      </LowSheet>
    </View>
  );
};

/**
 * Shows what is typed at once: `note` follows a moment later, and would take back keys typed in between. On a low screen
 * Android edits it in its own view over the whole screen, as the sheet has no room over the keyboard there.
 */
const Note = ({
  labelHidden,
  note,
  onChange,
}: {
  readonly labelHidden: boolean;
  readonly note: string;
  readonly onChange: (text: string) => void;
}) => {
  const [text, setText] = useState(note);
  return (
    <TextField
      label={noteLabel}
      labelHidden={labelHidden}
      value={text}
      onChangeText={(typed) => {
        setText(typed);
        onChange(typed);
      }}
      multiline
      autoFocus={note === ''}
    />
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end' },
  passage: { flexGrow: 0 },
  actions: { flexDirection: 'row', gap: space[3] },
  half: { flex: 1 },
});
