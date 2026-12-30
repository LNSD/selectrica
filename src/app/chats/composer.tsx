import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ChatId } from '../../client/chats';
import { NoticeCap } from '../../design/connection-notice';
import { MessageField } from '../../design/message-field';
import { space } from '../../design/space';
import type { PlaceId } from '../../services/workspace-list';
import { NoticeRoom, useNoticeHost } from '../connection/notice';
import { useCoveredHeight } from '../covered-height';
import { afterReplyText, messageLabel, notSentText, offlineText, signedOutText } from './messages';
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
  onSend,
  canSend,
  hint,
  error,
  disabled,
  autoFocus,
  children,
}: {
  readonly label: string;
  readonly text: string;
  readonly onChangeText: (text: string) => void;
  readonly onSend: () => void;
  readonly canSend: boolean;
  /** Why Send is off, unless the connection is what keeps it off. */
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  readonly children: ReactNode;
}) => {
  const navigation = useNavigation();
  const host = useNoticeHost(() => navigation.navigate('Connection'));
  const { left, right } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  const [height, setHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();
  const { problem } = host;
  const cannotSend =
    problem === 'signed-out' ? signedOutText : problem === undefined ? undefined : offlineText;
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
            onSend={onSend}
            canSend={canSend && problem === undefined && text.trim() !== ''}
            hint={cannotSend ?? hint}
            error={error}
            cap={<NoticeCap {...host.shown} />}
            mostLines={windowHeight < lowWindow ? 2 : 6}
            disabled={disabled}
            autoFocus={autoFocus}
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
  isWorking,
  canSend,
  children,
}: {
  readonly place: PlaceId;
  readonly id: ChatId;
  readonly isWorking: boolean;
  readonly canSend: boolean;
  readonly children: ReactNode;
}) => {
  const { draft, write, send } = useDraft(place, id);
  return (
    <AtBottom
      label={messageLabel}
      text={draft.text}
      onChangeText={write}
      onSend={send}
      canSend={canSend}
      hint={isWorking ? afterReplyText : undefined}
      error={Option.getOrUndefined(Option.map(draft.notSent, notSentText))}
    >
      {children}
    </AtBottom>
  );
};
