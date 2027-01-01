import { useIsFocused, useNavigation } from '@react-navigation/native';
import { type ReactNode, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ChatId } from '../../client/chats';
import { NoticeCap } from '../../design/connection-notice';
import {
  type FieldAction,
  type FieldNote,
  MessageField,
  type StopControl,
} from '../../design/message-field';
import { Panel } from '../../design/panel';
import { QuoteCard } from '../../design/quote';
import type { OpenReference } from '../../design/reference-address';
import { space } from '../../design/space';
import type { Standing } from '../../services/action';
import type { SendsTo } from '../../services/chat-page';
import { contentOf, isSendable, type Quote } from '../../services/chat-quotes';
import type { PlaceId } from '../../services/workspace-list';
import { NoticeRoom, useNoticeHost } from '../connection/notice';
import { useCoveredHeight } from '../covered-height';
import { DraftImageCard, imageHint, withImageProblem } from './draft-image';
import {
  addNoteLabel,
  afterReplyLabel,
  afterReplyText,
  checkingMessagesLabel,
  checkMessagesLabel,
  messageLabel,
  notesMissingText,
  notSentText,
  offlineStopText,
  offlineText,
  queueText,
  removeQuoteLabel,
  sendAnywayLabel,
  signedOutStopText,
  signedOutText,
  stoppingText,
  undoLabel,
  wasSentLabel,
} from './messages';
import { useDraft } from './view';

/** Under this height, a phone on its side, the keyboard leaves room for few lines. */
export const lowWindow = 480;

/** What went wrong with what is in the field, or that the person settled it, and what they can do about it. */
export interface Problem extends Pick<FieldNote, 'kind' | 'text'> {
  readonly actions?: ReadonlyArray<
    Pick<FieldAction, 'label' | 'onPress'> & {
      /**
       * For one that sends: it is off while no message can be sent. `asks-server-first` sends only once the server has
       * answered another request, so it stays on while the server cannot be reached.
       */
      readonly sends?: 'when-connected' | 'asks-server-first';
      readonly isBusy?: boolean;
    }
  >;
}

type ProblemAction = NonNullable<Problem['actions']>[number];

/**
 * What a field says of a send that failed, `said` in its own words, and what can be done where it may have been taken:
 * look for it, say that it was, which can be undone, and once the person was told to look, send all the same.
 */
export const problemOf = (
  text: string,
  standing: Standing,
  said: (standing: Standing) => string | undefined,
  {
    look,
    taken,
    again,
    undo,
  }: Readonly<Record<'look' | 'taken' | 'again' | 'undo', ProblemAction>>,
): Problem | undefined => {
  const words = said(standing);
  if (words === undefined) return undefined;
  if (standing.is === 'settled') return { kind: 'settled', text: words, actions: [undo] };
  // With nothing in the field there is nothing to send again. What may have been sent is still known, and told once
  // something is.
  if (text.trim() === '') return undefined;
  if (standing.is !== 'unknown') return { kind: 'error', text: words };
  const actions = standing.mustCheck
    ? [look, taken, { ...again, sends: 'when-connected' as const }]
    : [look, taken];
  return { kind: 'error', text: words, actions };
};

/** What sending does while an agent works. */
type SendsDuring = Exclude<SendsTo, 'start'>;

/**
 * What is above a message field, over that field, which owns the bottom of the screen: it stays above the keyboard and the
 * system bar, with the connection notice as its cap. `canSend` says whether a message is taken now, whatever is written.
 */
export const AtBottom = ({
  label,
  text,
  onChangeText,
  onPressReference,
  onSend,
  canSend,
  during,
  onSendLater,
  stop,
  hint,
  wrong,
  quotes,
  image,
  addImage,
  isEmpty,
  isReady,
  disabled,
  autoFocus,
  instead,
  children,
}: {
  readonly label: string;
  readonly text: string;
  readonly onChangeText: (text: string) => void;
  readonly onPressReference?: ((reference: OpenReference) => void) | undefined;
  readonly onSend: () => void;
  readonly canSend: boolean;
  /** What sending does while the agent works; undefined while it starts a reply. */
  readonly during?: SendsDuring | undefined;
  /** Sends a message that would go into the reply after it instead. */
  readonly onSendLater?: (() => void) | undefined;
  /** Stops the agent, while the field is empty or nothing can be sent during a reply. */
  readonly stop?: StopControl | undefined;
  /** Why Send is off, unless the connection is what keeps it off. */
  readonly hint?: string | undefined;
  readonly wrong: Problem | undefined;
  /** The passages quoted, over the text. */
  readonly quotes?: ReactNode;
  readonly image?: ReactNode;
  /** Opens the phone's photos, where the message can take an image. */
  readonly addImage?: { readonly onPress: () => void; readonly isOn: boolean } | undefined;
  /** Whether it holds nothing, neither text, nor a passage, nor an image. */
  readonly isEmpty: boolean;
  /** Whether what it holds can be sent as it is. */
  readonly isReady: boolean;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  /** Takes the field's place where nothing can be written. */
  readonly instead?: ReactNode;
  readonly children: ReactNode;
}) => {
  const navigation = useNavigation();
  const isInFront = useIsFocused();
  const host = useNoticeHost(() => navigation.navigate('Connection'));
  const { left, right } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  const [height, setHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();
  const { problem } = host;
  const stopping = isEmpty || during === 'nowhere' ? stop : undefined;
  const [signedOut, offline] =
    stopping === undefined ? [signedOutText, offlineText] : [signedOutStopText, offlineStopText];
  // Stop needs no reason of its own while it can be tapped.
  const whyOff = stop?.isBusy
    ? stoppingText
    : stopping === undefined || !isEmpty
      ? hint
      : undefined;
  const isWritten = canSend && isReady;
  const isOn = isWritten && problem === undefined;
  const isServerAway = problem === 'server-unreachable' || problem === 'server-problem';
  const canRun = {
    'when-connected': isOn,
    'asks-server-first': isOn || (isWritten && isServerAway),
  };
  const cannotSend =
    problem === 'signed-out' ? signedOut : problem === undefined ? undefined : offline;
  return (
    <View style={{ flex: 1, paddingBottom: covered }}>
      <NoticeRoom host={host} top={covered + height} isInPlace>
        {children}
        <View
          onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
          style={{
            paddingTop: space[2],
            paddingBottom: space[2],
            paddingLeft: left + space[3],
            paddingRight: right + space[3],
          }}
        >
          {instead ? (
            <Panel style={{ gap: space[3] }}>
              <NoticeCap {...host.shown} />
              {instead}
            </Panel>
          ) : (
            <MessageField
              label={label}
              value={text}
              onChangeText={onChangeText}
              onPressReference={onPressReference}
              onSend={onSend}
              canSend={isOn}
              during={isEmpty || during === 'nowhere' ? undefined : during}
              later={onSendLater && { label: afterReplyLabel, onPress: onSendLater }}
              stop={stopping && { ...stopping, isOn: stopping.isOn && problem === undefined }}
              hint={cannotSend ?? whyOff}
              note={
                wrong && {
                  ...wrong,
                  actions: wrong.actions?.map(({ label, onPress, sends, isBusy }) => ({
                    label,
                    onPress,
                    disabled: isBusy === true || (sends !== undefined && !canRun[sends]),
                  })),
                }
              }
              cap={<NoticeCap {...host.shown} />}
              quotes={quotes}
              image={image}
              addImage={addImage}
              mostLines={windowHeight < lowWindow ? 2 : 6}
              disabled={disabled}
              autoFocus={autoFocus}
              covered={!isInFront}
            />
          )}
        </View>
      </NoticeRoom>
    </View>
  );
};

/** What one card takes with the space over it. */
const oneCard = 2 * space[8];

/** The passages quoted in a message. More than have room scroll, so the text under them stays in sight. */
const QuoteCards = ({
  quotes,
  disabled,
  onOpen,
  onRemove,
}: {
  readonly quotes: ReadonlyArray<Quote>;
  readonly disabled: boolean;
  readonly onOpen: (quote: string) => void;
  readonly onRemove: (quote: string) => void;
}) => {
  const { height } = useWindowDimensions();
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ maxHeight: height < lowWindow ? oneCard : height / 4 }}
      contentContainerStyle={styles.quotes}
    >
      {quotes.map(({ id, excerpt, isCode, note }) => (
        <QuoteCard
          key={id}
          excerpt={excerpt}
          isCode={isCode}
          note={note.trim() === '' ? undefined : note.trim()}
          noteLabel={addNoteLabel}
          removeLabel={removeQuoteLabel}
          disabled={disabled}
          onPress={() => onOpen(id)}
          onRemove={() => onRemove(id)}
        />
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  quotes: { gap: space[2], paddingTop: space[2], paddingHorizontal: space[2] },
});

/** A conversation over its own message field. */
export const WithMessageField = ({
  place,
  id,
  sendsTo,
  canSend,
  stop,
  notStopped,
  check,
  onPressReference,
  instead,
  children,
}: {
  readonly place: PlaceId;
  readonly id: ChatId;
  readonly sendsTo: SendsTo;
  readonly canSend: boolean;
  readonly stop: StopControl | undefined;
  /** Why the reply was not stopped, or may not have been. */
  readonly notStopped: string | undefined;
  /** Loads the newest messages, for the person to look for one that may have been sent. */
  readonly check: { readonly onPress: () => void; readonly isBusy: boolean };
  readonly onPressReference: (reference: OpenReference) => void;
  /** Takes the field's place in a conversation that takes no message. What is written in the field is kept. */
  readonly instead?: ReactNode;
  readonly children: ReactNode;
}) => {
  const navigation = useNavigation();
  const {
    draft,
    write,
    removeQuote,
    pickImage,
    removeImage,
    cancelUpload,
    send,
    sendChecked,
    confirm,
    undoConfirm,
  } = useDraft(place, id);
  const { text, quotes, image, upload, standing, isAvailable } = draft;
  const isUploading = upload.is === 'uploading';
  const content = contentOf(draft);
  const isReady = isSendable(draft);
  // Kept for a message whose image did not upload, which goes out as it was first asked.
  const steers = useRef(false);
  const sendNow = (steer: boolean) => {
    steers.current = steer;
    send(steer);
  };
  const wrong: Problem | undefined =
    notStopped !== undefined
      ? { kind: 'error', text: notStopped }
      : withImageProblem(
          upload,
          () => send(steers.current),
          problemOf(content, standing, notSentText, {
            look: { ...check, label: check.isBusy ? checkingMessagesLabel : checkMessagesLabel },
            taken: { label: wasSentLabel, onPress: confirm },
            again: { label: sendAnywayLabel, onPress: () => sendChecked(sendsTo === 'steer') },
            undo: { label: undoLabel, onPress: undoConfirm },
          }),
        );
  return (
    <AtBottom
      label={messageLabel}
      text={text}
      onChangeText={write}
      onPressReference={onPressReference}
      onSend={() => sendNow(sendsTo === 'steer')}
      during={sendsTo === 'start' ? undefined : sendsTo}
      onSendLater={sendsTo === 'steer' ? () => sendNow(false) : undefined}
      canSend={canSend && sendsTo !== 'nowhere' && !isUploading}
      stop={stop}
      hint={
        (sendsTo === 'nowhere' ? afterReplyText : undefined) ??
        (quotes.length > 0 && !isReady ? notesMissingText(quotes.length) : undefined) ??
        imageHint(image, content) ??
        (sendsTo === 'queue' && isReady ? queueText : undefined)
      }
      isEmpty={content.trim() === '' && image === undefined}
      isReady={isReady}
      quotes={
        quotes.length === 0 ? undefined : (
          <QuoteCards
            quotes={quotes}
            disabled={!isAvailable || isUploading}
            onOpen={(quote) => navigation.navigate('Quote', { conversation: id, quote })}
            onRemove={removeQuote}
          />
        )
      }
      image={
        image && (
          <DraftImageCard
            place={place}
            image={image}
            upload={upload}
            disabled={!isAvailable}
            removeImage={removeImage}
            cancelUpload={cancelUpload}
          />
        )
      }
      addImage={
        image === undefined
          ? { onPress: pickImage, isOn: isAvailable && standing.is !== 'running' }
          : undefined
      }
      wrong={wrong}
      disabled={!isAvailable || isUploading}
      instead={instead}
    >
      {children}
    </AtBottom>
  );
};
