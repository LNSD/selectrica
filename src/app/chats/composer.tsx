import { useIsFocused, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ChatId } from '../../client/chats';
import { NoticeCap } from '../../design/connection-notice';
import { MessageField, type StopControl } from '../../design/message-field';
import type { OpenReference } from '../../design/reference-address';
import { space } from '../../design/space';
import type { PlaceId } from '../../services/workspace-list';
import { NoticeRoom, useNoticeHost } from '../connection/notice';
import { useCoveredHeight } from '../covered-height';
import {
  messageLabel,
  notSentText,
  offlineStopText,
  offlineText,
  signedOutStopText,
  signedOutText,
  stoppingText,
} from './messages';
import { useDraft } from './view';

/** Under this height, a phone on its side, the keyboard leaves room for few lines. */
export const lowWindow = 480;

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
  stop,
  hint,
  error,
  disabled,
  autoFocus,
  children,
}: {
  readonly label: string;
  readonly text: string;
  readonly onChangeText: (text: string) => void;
  readonly onPressReference?: ((reference: OpenReference) => void) | undefined;
  readonly onSend: () => void;
  readonly canSend: boolean;
  /** Stops the agent, while the field is empty. */
  readonly stop?: StopControl | undefined;
  /** Why Send is off, unless the connection is what keeps it off. */
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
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
  const isEmpty = text.trim() === '';
  const stopping = isEmpty ? stop : undefined;
  const [signedOut, offline] =
    stopping === undefined ? [signedOutText, offlineText] : [signedOutStopText, offlineStopText];
  // Stop needs no reason of its own while it can be tapped.
  const whyOff = stop?.isBusy ? stoppingText : stopping === undefined ? hint : undefined;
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
          <MessageField
            label={label}
            value={text}
            onChangeText={onChangeText}
            onPressReference={onPressReference}
            onSend={onSend}
            canSend={canSend && problem === undefined && !isEmpty}
            stop={stopping && { ...stopping, isOn: stopping.isOn && problem === undefined }}
            hint={cannotSend ?? whyOff}
            error={error}
            cap={<NoticeCap {...host.shown} />}
            mostLines={windowHeight < lowWindow ? 2 : 6}
            disabled={disabled}
            autoFocus={autoFocus}
            covered={!isInFront}
          />
        </View>
      </NoticeRoom>
    </View>
  );
};

/** A conversation over its own message field. */
export const WithMessageField = ({
  place,
  id,
  whySendIsOff,
  canSend,
  stop,
  notStopped,
  onPressReference,
  children,
}: {
  readonly place: PlaceId;
  readonly id: ChatId;
  readonly whySendIsOff: string | undefined;
  readonly canSend: boolean;
  readonly stop: StopControl | undefined;
  /** Why the reply was not stopped, or may not have been. */
  readonly notStopped: string | undefined;
  readonly onPressReference: (reference: OpenReference) => void;
  readonly children: ReactNode;
}) => {
  const { draft, write, send } = useDraft(place, id);
  return (
    <AtBottom
      label={messageLabel}
      text={draft.text}
      onChangeText={write}
      onPressReference={onPressReference}
      onSend={send}
      canSend={canSend}
      stop={stop}
      hint={whySendIsOff}
      error={notStopped ?? Option.getOrUndefined(Option.map(draft.notSent, notSentText))}
    >
      {children}
    </AtBottom>
  );
};
