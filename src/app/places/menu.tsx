import { StackActions, useNavigation, useNavigationState } from '@react-navigation/native';
import { type ComponentProps, useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WorkspaceId } from '../../client/workspaces';
import { NoticeCap, PillShape } from '../../design/connection-notice';
import { MenuCard, MenuRow, MenuScrim, MenuSheet } from '../../design/menu-card';
import { MoreCover } from '../../design/places-bar';
import { radius, space } from '../../design/space';
import type { Listed } from '../../services/workspace';
import { agentsTitle } from '../agents/messages';
import { useAgentsState } from '../agents/state';
import { useAppearance } from '../appearance/state';
import { useClose } from '../close';
import { runtimesTitle } from '../computers/messages';
import { useRuntimesState } from '../computers/state';
import { NoticeRoom, useNoticeHost } from '../connection/notice';
import { useFloatingEdge, useSystemInsets } from '../covered-height';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { useStateWord } from '../settings/button';
import { settingsTitle } from '../settings/messages';
import { SignedIn } from '../signed-in';
import { skillsTitle } from '../skills/messages';
import { useSkillsState } from '../skills/state';
import { squadsTitle } from '../squads/messages';
import { useSquadsState } from '../squads/state';
import { WorkspaceAvatar } from '../workspace/avatar';
import { closeLabel, switchName, switchText, workspaceText } from '../workspace/messages';
import { useChosen } from '../workspace/page';
import { BottomBar, useBar } from './bar';
import { currentScreen, type ListName, type PlaceName } from './rules';

/**
 * The full menu, over a place and its bar (adr-017 decision 5): the workspace with the way to another, then every view
 * the bar does not hold, with its state. It closes as it opens a screen, so Back never returns to it. Over a floating bar it is a card, and its own copy
 * of the bar stands where the place's does, undimmed, so the places and the notice's action work with the menu open. Over a
 * Material bar it is a sheet that covers the bar, so it holds the notice itself.
 */
export default function FullMenu() {
  return <SignedIn>{() => <Chosen />}</SignedIn>;
}

const Chosen = () => {
  const { view, chosen, name } = useChosen();
  if (view === undefined) return <NothingYet />;
  // The places say why there is none.
  if (chosen === undefined || name === undefined) return <Replace to="Places" />;
  return <Shown workspace={chosen} name={name} />;
};

/** The screens the menu opens in its own place. */
type Opened = 'Settings' | 'Connection' | 'SwitchWorkspace' | 'NewChat';

const Shown = ({ workspace, name }: { readonly workspace: Listed; readonly name: string }) => {
  const navigation = useNavigation();
  const close = useClose();
  const { bar: look } = useAppearance();
  const current = useNavigationState(currentScreen);
  const open = (screen: Opened) => navigation.dispatch(StackActions.replace(screen));
  const goTo = (to: PlaceName | ListName) => {
    if (to === current) close();
    else navigation.navigate('Places', { screen: to }, { pop: true });
  };
  const content = {
    workspace: name,
    about: workspaceText,
    avatar: <WorkspaceAvatar workspace={workspace} />,
    switchName: switchName(name),
    switchLabel: switchText,
    onSwitch: () => open('SwitchWorkspace'),
    children: <Rows workspace={workspace.id} onList={goTo} onSettings={() => open('Settings')} />,
  };
  const onConnection = () => open('Connection');
  return look === 'material' ? (
    <Sheet content={content} onConnection={onConnection} close={close} />
  ) : (
    <Card
      content={content}
      workspace={workspace.id}
      onConnection={onConnection}
      onPlace={goTo}
      onNewChat={() => open('NewChat')}
      close={close}
    />
  );
};

type Content = ComponentProps<typeof MenuCard>;

/** Over a floating bar: a card above a copy of that bar. */
const Card = ({
  content,
  workspace,
  onConnection,
  onPlace,
  onNewChat,
  close,
}: {
  readonly content: Content;
  readonly workspace: WorkspaceId;
  readonly onConnection: () => void;
  readonly onPlace: (place: PlaceName) => void;
  readonly onNewChat: () => void;
  readonly close: () => void;
}) => {
  const { height } = useWindowDimensions();
  const { top, left, right } = useSafeAreaInsets();
  const bar = useBar(onConnection);
  // A notice is right under the card unless New chat stands between them. The card then reaches behind it as far as its
  // round corners do, so that nothing of the page shows between the two.
  const meetsNotice = bar.host.height > 0 && !bar.isOver;
  const covered = meetsNotice ? radius.bar : 0;
  const bottom = meetsNotice ? bar.top - covered : bar.top + space[2];
  return (
    <NoticeRoom host={bar.host} top={bar.top}>
      <View style={styles.screen}>
        <MenuScrim name={closeLabel} onPress={close} />
        <View
          pointerEvents="box-none"
          style={[styles.placed, { bottom, left: left + space[3], right: right + space[3] }]}
        >
          <MenuCard {...content} covered={covered} maxHeight={height - bottom - top - space[2]} />
        </View>
        <BottomBar
          bar={bar}
          workspace={workspace}
          current="More"
          onPlace={onPlace}
          onMore={close}
          onNewChat={onNewChat}
        />
      </View>
    </NoticeRoom>
  );
};

/** The longest time between the two taps of a double tap on More, in milliseconds. */
const doubleTap = 500;

/** Over a Material bar: a sheet that covers the bar, with the notice at its end. */
const Sheet = ({
  content,
  onConnection,
  close,
}: {
  readonly content: Content;
  readonly onConnection: () => void;
  readonly close: () => void;
}) => {
  const { height } = useWindowDimensions();
  const { top, left, right } = useSafeAreaInsets();
  const host = useNoticeHost(onConnection);
  const { edge } = useFloatingEdge();
  const { bottom } = useSystemInsets();
  const [justOpened, setJustOpened] = useState(true);
  useEffect(() => {
    const opened = setTimeout(() => setJustOpened(false), doubleTap);
    return () => clearTimeout(opened);
  }, []);
  return (
    <NoticeRoom host={host} top={host.height === 0 ? 0 : edge + host.height}>
      <View style={styles.screen}>
        <MenuScrim name={closeLabel} onPress={close} />
        <View pointerEvents="box-none" style={[styles.placed, styles.sheet]}>
          <MenuSheet
            {...content}
            maxHeight={height - top - space[4]}
            edges={{ bottom: edge, left, right }}
            foot={
              <View style={styles.foot}>
                <PillShape>
                  <NoticeCap {...host.shown} />
                </PillShape>
              </View>
            }
            onClose={close}
          />
        </View>
        {justOpened ? <MoreCover edges={{ bottom, left, right }} /> : null}
      </View>
    </NoticeRoom>
  );
};

const Rows = ({
  workspace,
  onList,
  onSettings,
}: {
  readonly workspace: WorkspaceId;
  readonly onList: (list: ListName) => void;
  readonly onSettings: () => void;
}) => {
  const connection = useStateWord();
  return (
    <>
      <MenuRow
        symbol="agents"
        title={agentsTitle}
        state={useAgentsState(workspace)}
        onPress={() => onList('Agents')}
      />
      <MenuRow
        symbol="squads"
        title={squadsTitle}
        state={useSquadsState(workspace)}
        onPress={() => onList('Squads')}
      />
      <MenuRow
        symbol="skills"
        title={skillsTitle}
        state={useSkillsState(workspace)}
        onPress={() => onList('Skills')}
      />
      <MenuRow
        symbol="runtimes"
        title={runtimesTitle}
        state={useRuntimesState(workspace)}
        onPress={() => onList('Runtimes')}
      />
      <MenuRow
        symbol="settings"
        title={settingsTitle}
        state={connection === undefined ? 'unknown' : { parts: [connection] }}
        onPress={onSettings}
      />
    </>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  placed: { position: 'absolute' },
  sheet: { bottom: 0, left: 0, right: 0 },
  foot: { marginHorizontal: space[3] },
});
