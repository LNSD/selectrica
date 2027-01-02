import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WorkspaceId } from '../../client/workspaces';
import { NoticeCap, NoticePill } from '../../design/connection-notice';
import {
  BarFade,
  barHeight,
  barMargin,
  isNewChatOver,
  newChatRoom,
  PlacesBar,
} from '../../design/places-bar';
import { useTextScale } from '../../design/text';
import { useAppearance } from '../appearance/state';
import { autopilotsTitle } from '../autopilots/messages';
import { useAutopilotsAttention } from '../autopilots/state';
import { chatsTitle, newChatTitle, unreadText } from '../chats/messages';
import { useUnreadReplies } from '../chats/state';
import { NoticeRoom, useNoticeHost } from '../connection/notice';
import { useFloatingEdge, useSystemInsets } from '../covered-height';
import { attentionText, teamTitle } from '../team/messages';
import { useTeamAttention } from '../team/state';
import { useChosen } from '../workspace/page';
import { moreTitle } from './messages';
import { isPlace, type PlaceName } from './rules';

/**
 * The bar of a screen, with the connection notice as its cap. `top` is how high the two reach from the bottom of the
 * screen. It is told at once as the notice comes and goes, not while it moves. `onConnection` opens
 * the Connection screen.
 */
export const useBar = (onConnection: () => void) => {
  const inFront = useIsFocused();
  const { bar: look } = useAppearance();
  const host = useNoticeHost(onConnection);
  const [height, setHeight] = useState(barHeight);
  const system = useSystemInsets();
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const isOver = isNewChatOver(look, {
    width: width - left - right,
    textScale: useTextScale(),
  });
  const floating = useFloatingEdge();
  // The keyboard of a screen over this one is not this one's.
  const away = floating.keyboardUp && inFront;
  // Where the items end, and the pill in their place: a Material bar fills what is beneath, a floating one leaves it free.
  const edgeToEdge = look === 'material' && !away;
  const edge = edgeToEdge ? system.bottom : floating.edge;
  const top = away
    ? host.height === 0
      ? 0
      : edge + host.height
    : edge + height + host.height + (isOver ? newChatRoom : 0);
  return { look, isOver, host, edgeToEdge, edge, away, top, height, setHeight };
};

type Bar = ReturnType<typeof useBar>;

const counted = (number: number, words: (count: number) => string) =>
  number === 0 ? undefined : { number, words: words(number) };

/** Draws the bar over the bottom of the screen that holds it. New chat is a control of its own beside it, or over it
 * where the titles need its room. The keyboard takes
 * their place, and the notice stays above. */
export const BottomBar = ({
  bar: { look, isOver, host, edgeToEdge, edge, away, setHeight },
  workspace,
  current,
  onPlace,
  onMore,
  onNewChat,
}: {
  readonly bar: Bar;
  readonly workspace: WorkspaceId;
  /** More while the full menu, or a list it opens, is in front. */
  readonly current: PlaceName | 'More';
  readonly onPlace: (place: PlaceName) => void;
  readonly onMore: () => void;
  readonly onNewChat: () => void;
}) => {
  const { left, right } = useSafeAreaInsets();
  const unread = useUnreadReplies(workspace);
  const team = useTeamAttention(workspace);
  const autopilots = useAutopilotsAttention(workspace);
  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.placed,
        edgeToEdge
          ? { bottom: 0, left: 0, right: 0 }
          : { bottom: edge, left: left + barMargin, right: right + barMargin },
      ]}
    >
      {away ? (
        <NoticePill {...host.shown} />
      ) : (
        <PlacesBar
          look={look}
          isNewChatOver={isOver}
          edges={{ bottom: edge, left, right }}
          cap={<NoticeCap {...host.shown} />}
          onHeight={setHeight}
          newChat={{ name: newChatTitle, onPress: onNewChat }}
          items={[
            {
              symbol: 'Chats',
              title: chatsTitle,
              current: current === 'Chats',
              count: counted(unread, unreadText),
              onPress: () => onPlace('Chats'),
            },
            {
              symbol: 'Team',
              title: teamTitle,
              current: current === 'Team',
              count: counted(team, attentionText),
              onPress: () => onPlace('Team'),
            },
            {
              symbol: 'Autopilots',
              title: autopilotsTitle,
              current: current === 'Autopilots',
              count: counted(autopilots, attentionText),
              onPress: () => onPlace('Autopilots'),
            },
            { symbol: 'More', title: moreTitle, current: current === 'More', onPress: onMore },
          ]}
        />
      )}
    </View>
  );
};

const BarContext = createContext<Bar | undefined>(undefined);

/** Gives every place and list its room over the bar, as the bottom inset, so no place measures it. */
export const BarRoom = ({ children }: { readonly children: ReactNode }) => {
  const navigation = useNavigation();
  const bar = useBar(() => navigation.navigate('Connection'));
  return (
    <NoticeRoom host={bar.host} top={bar.top}>
      <BarContext value={bar}>{children}</BarContext>
    </NoticeRoom>
  );
};

/** The bar as the navigator of the places draws it. A tap on the current place only tells it so, and it scrolls to its top. */
export const TabBar = ({ state, navigation }: BottomTabBarProps) => {
  const root = useNavigation();
  const bar = useContext(BarContext);
  const { chosen } = useChosen();
  const route = state.routes[state.index];
  if (bar === undefined || chosen === undefined || route === undefined) return null;
  const onPlace = (place: PlaceName) => {
    const target = state.routes.find(({ name }) => name === place);
    if (target === undefined) return;
    const { defaultPrevented } = navigation.emit({
      type: 'tabPress',
      target: target.key,
      canPreventDefault: true,
    });
    if (target !== route && !defaultPrevented) navigation.navigate(place);
  };
  return (
    <>
      {/* Not under the menu's copy of the bar, where it would stand out from the dimmed page. */}
      {bar.look === 'floating' && !bar.away ? (
        <BarFade height={bar.height} edge={bar.edge} />
      ) : null}
      <BottomBar
        bar={bar}
        workspace={chosen.id}
        current={isPlace(route.name) ? route.name : 'More'}
        onPlace={onPlace}
        onMore={() => root.navigate('Menu')}
        onNewChat={() => root.navigate('NewChat')}
      />
    </>
  );
};

const styles = StyleSheet.create({ placed: { position: 'absolute' } });
