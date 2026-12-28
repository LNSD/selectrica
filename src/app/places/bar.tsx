import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WorkspaceId } from '../../client/workspaces';
import { NoticeCap, NoticePill } from '../../design/connection-notice';
import { barHeight, PlacesBar } from '../../design/places-bar';
import { space } from '../../design/space';
import { autopilotsTitle } from '../autopilots/messages';
import { useAutopilotsAttention } from '../autopilots/state';
import { NoticeRoom, useNoticeHost } from '../connection/notice';
import { useFloatingEdge } from '../covered-height';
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
  const host = useNoticeHost(onConnection);
  const [height, setHeight] = useState(barHeight);
  const { edge, keyboardUp } = useFloatingEdge();
  // The keyboard of a screen over this one is not this one's.
  const away = keyboardUp && inFront;
  const top = away ? (host.height === 0 ? 0 : edge + host.height) : edge + height + host.height;
  return { host, edge, away, top, setHeight };
};

type Bar = ReturnType<typeof useBar>;

const counted = (number: number) =>
  number === 0 ? undefined : { number, words: attentionText(number) };

/** Draws the bar over the bottom of the screen that holds it. The keyboard takes its place, and the notice stays above. */
export const FloatingBar = ({
  bar: { host, edge, away, setHeight },
  workspace,
  current,
  onPlace,
  onMore,
}: {
  readonly bar: Bar;
  readonly workspace: WorkspaceId;
  readonly current: PlaceName | 'More';
  readonly onPlace: (place: PlaceName) => void;
  readonly onMore: () => void;
}) => {
  const { left, right } = useSafeAreaInsets();
  const team = useTeamAttention(workspace);
  const autopilots = useAutopilotsAttention(workspace);
  return (
    <View
      pointerEvents="box-none"
      style={[styles.floating, { bottom: edge, left: left + space[3], right: right + space[3] }]}
    >
      {away ? (
        <NoticePill {...host.shown} />
      ) : (
        <PlacesBar
          cap={<NoticeCap {...host.shown} />}
          onHeight={setHeight}
          items={[
            {
              symbol: 'Team',
              title: teamTitle,
              current: current === 'Team',
              count: counted(team),
              onPress: () => onPlace('Team'),
            },
            {
              symbol: 'Autopilots',
              title: autopilotsTitle,
              current: current === 'Autopilots',
              count: counted(autopilots),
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

/** Gives every place its room over the bar, as the bottom inset, so no place measures it. */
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
  if (bar === undefined || chosen === undefined || route === undefined || !isPlace(route.name))
    return null;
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
    <FloatingBar
      bar={bar}
      workspace={chosen.id}
      current={route.name}
      onPlace={onPlace}
      onMore={() => root.navigate('Menu')}
    />
  );
};

const styles = StyleSheet.create({ floating: { position: 'absolute' } });
