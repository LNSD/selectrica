import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatId } from '../../client/chats';
import { MenuScrim } from '../../design/menu-card';
import { LowSheet } from '../../design/sheet';
import { space } from '../../design/space';
import type { Kept } from '../../services/agents';
import type { ChatCopy, KeptChat } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useClose } from '../close';
import { useCoveredHeight } from '../covered-height';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { SignedIn } from '../signed-in';
import { closeLabel } from '../workspace/messages';
import { useChosen } from '../workspace/page';
import { useAgentOf, useChatsOf } from './view';

/** What a sheet about one conversation is given. */
export interface SheetOf {
  readonly place: ReadyList<ChatCopy>;
  readonly chat: KeptChat;
  readonly agent: Kept | undefined;
  /** Closes it, once: what was asked for here can end after the person has closed it, when another screen is in front. */
  readonly close: () => void;
  readonly isOpen: () => boolean;
}

const useCloseOnce = () => {
  const close = useClose();
  const latest = useRef(close);
  latest.current = close;
  const isOpenNow = useRef(true);
  useEffect(() => {
    isOpenNow.current = true;
    return () => {
      isOpenNow.current = false;
    };
  }, []);
  return {
    isOpen: useCallback(() => isOpenNow.current, []),
    close: useCallback(() => {
      if (!isOpenNow.current) return;
      isOpenNow.current = false;
      latest.current();
    }, []),
  };
};

/** A sheet about one conversation, over the list. It closes once the list has the conversation no more. */
export const ChatSheet = ({
  conversation,
  children,
}: {
  readonly conversation: string;
  readonly children: (of: SheetOf) => ReactNode;
}) => <SignedIn>{() => <InList id={ChatId.make(conversation)}>{children}</InList>}</SignedIn>;

const InList = ({
  id,
  children,
}: {
  readonly id: ChatId;
  readonly children: (of: SheetOf) => ReactNode;
}) => {
  const { view, chosen } = useChosen();
  const { ready, copy } = useChatsOf(chosen?.id);
  const closing = useCloseOnce();
  if (view === undefined) return <NothingYet />;
  // The places say why there is none.
  if (chosen === undefined) return <Replace to="Places" />;
  if (ready === undefined || copy === undefined) return <NothingYet />;
  const chat = copy.chats.find((its) => its.id === id);
  return chat === undefined ? (
    <Left close={closing.close} />
  ) : (
    <WithAgent place={ready} chat={chat} {...closing}>
      {children}
    </WithAgent>
  );
};

const Left = ({ close }: Pick<SheetOf, 'close'>) => {
  useEffect(close, [close]);
  return <NothingYet />;
};

const WithAgent = ({
  children,
  ...of
}: Omit<SheetOf, 'agent'> & { readonly children: (of: SheetOf) => ReactNode }) => {
  const agent = useAgentOf(of.place.workspace)(of.chat.agent);
  return children({ ...of, agent });
};

/** The sheet as it is drawn, clear of the keyboard and of the phone's own bars. */
export const LowOver = ({
  title,
  about,
  onClose,
  children,
}: {
  readonly title: string;
  readonly about?: string | undefined;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => {
  const { top, bottom, left, right } = useSafeAreaInsets();
  const covered = useCoveredHeight();
  return (
    <View style={[styles.screen, { paddingTop: top + space[2] }]}>
      <MenuScrim name={closeLabel} onPress={onClose} />
      <LowSheet
        title={title}
        about={about}
        edges={{ bottom: Math.max(bottom, covered), left, right }}
        onClose={onClose}
      >
        {children}
      </LowSheet>
    </View>
  );
};

const styles = StyleSheet.create({ screen: { flex: 1, justifyContent: 'flex-end' } });
