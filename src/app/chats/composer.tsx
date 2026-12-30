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
const lowWindow = 480;

/**
 * A conversation over its message field, which owns the bottom of the screen: it stays above the keyboard and the system bar,
 * with the connection notice as its cap. `canSend` says whether the conversation takes a message now, whatever is written.
 */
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
  const navigation = useNavigation();
  const host = useNoticeHost(() => navigation.navigate('Connection'));
  const { left, right } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  const [height, setHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();
  const { draft, write, send } = useDraft(place, id);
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
            label={messageLabel}
            value={draft.text}
            onChangeText={write}
            onSend={send}
            canSend={canSend && problem === undefined && draft.text.trim() !== ''}
            hint={cannotSend ?? (isWorking ? afterReplyText : undefined)}
            error={Option.getOrUndefined(Option.map(draft.notSent, notSentText))}
            cap={<NoticeCap {...host.shown} />}
            mostLines={windowHeight < lowWindow ? 2 : 6}
          />
        </View>
      </NoticeRoom>
    </View>
  );
};
