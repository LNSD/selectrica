import { StackActions, useNavigation, useNavigationState } from '@react-navigation/native';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuCard, MenuRow, MenuScrim } from '../../design/menu-card';
import { space } from '../../design/space';
import type { Listed } from '../../services/workspace';
import { useAgentsState } from '../agents/button';
import { agentsTitle } from '../agents/messages';
import { autopilotsTitle } from '../autopilots/messages';
import { useAutopilotsState } from '../autopilots/state';
import { useClose } from '../close';
import { useRuntimesState } from '../computers/button';
import { runtimesTitle } from '../computers/messages';
import { NoticeRoom } from '../connection/notice';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { useStateWord } from '../settings/button';
import { settingsTitle } from '../settings/messages';
import { SignedIn } from '../signed-in';
import { useSkillsState } from '../skills/button';
import { skillsTitle } from '../skills/messages';
import { useSquadsState } from '../squads/button';
import { squadsTitle } from '../squads/messages';
import { teamTitle } from '../team/messages';
import { useTeamState } from '../team/state';
import { WorkspaceAvatar } from '../workspace/avatar';
import { closeLabel, switchName, switchText, workspaceText } from '../workspace/messages';
import { useChosen } from '../workspace/page';
import { FloatingBar, useBar } from './bar';
import { currentPlace, type PlaceName } from './rules';

/**
 * The full menu, over a place and its bar (adr-017 decision 5): the workspace with the way to another, then every view with
 * its state. It closes as it opens a screen, so Back never returns to it. Its own copy of the bar stands where the
 * place's does, undimmed, so the places and the notice's action work with the menu open.
 */
export default function FullMenu() {
  return <SignedIn>{({ now }) => <Chosen now={now} />}</SignedIn>;
}

const Chosen = ({ now }: { readonly now: number }) => {
  const { view, chosen, name } = useChosen();
  if (view === undefined) return <NothingYet />;
  // The places say why there is none.
  if (chosen === undefined || name === undefined) return <Replace to="Places" />;
  return <Shown workspace={chosen} name={name} now={now} />;
};

/** The screens the menu opens in its own place. */
type Opened =
  'Agents' | 'Squads' | 'Skills' | 'Runtimes' | 'Settings' | 'Connection' | 'SwitchWorkspace';

const Shown = ({
  workspace,
  name,
  now,
}: {
  readonly workspace: Listed;
  readonly name: string;
  readonly now: number;
}) => {
  const navigation = useNavigation();
  const close = useClose();
  const { height } = useWindowDimensions();
  const { top, left, right } = useSafeAreaInsets();
  const place = useNavigationState(currentPlace);
  const open = (screen: Opened) => navigation.dispatch(StackActions.replace(screen));
  const bar = useBar(() => open('Connection'));
  const onPlace = (to: PlaceName) => {
    if (to === place) close();
    else navigation.navigate('Places', { screen: to }, { pop: true });
  };
  return (
    <NoticeRoom host={bar.host} top={bar.top}>
      <View style={styles.screen}>
        <MenuScrim name={closeLabel} onPress={close} />
        <View
          pointerEvents="box-none"
          style={[
            styles.card,
            { bottom: bar.top + space[2], left: left + space[3], right: right + space[3] },
          ]}
        >
          <MenuCard
            workspace={name}
            about={workspaceText}
            avatar={<WorkspaceAvatar workspace={workspace} />}
            switchName={switchName(name)}
            switchLabel={switchText}
            onSwitch={() => open('SwitchWorkspace')}
            maxHeight={height - bar.top - top - space[4]}
          >
            <Rows workspace={workspace.id} now={now} place={place} onPlace={onPlace} open={open} />
          </MenuCard>
        </View>
        <FloatingBar
          bar={bar}
          workspace={workspace.id}
          current="More"
          onPlace={onPlace}
          onMore={close}
        />
      </View>
    </NoticeRoom>
  );
};

const Rows = ({
  workspace,
  now,
  place,
  onPlace,
  open,
}: {
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly place: PlaceName;
  readonly onPlace: (place: PlaceName) => void;
  readonly open: (screen: Opened) => void;
}) => {
  const connection = useStateWord();
  return (
    <>
      <MenuRow
        symbol="team"
        title={teamTitle}
        state={useTeamState(workspace, now)}
        current={place === 'Team'}
        onPress={() => onPlace('Team')}
      />
      <MenuRow
        symbol="agents"
        title={agentsTitle}
        state={useAgentsState(workspace)}
        onPress={() => open('Agents')}
      />
      <MenuRow
        symbol="squads"
        title={squadsTitle}
        state={useSquadsState(workspace)}
        onPress={() => open('Squads')}
      />
      <MenuRow
        symbol="skills"
        title={skillsTitle}
        state={useSkillsState(workspace)}
        onPress={() => open('Skills')}
      />
      <MenuRow
        symbol="runtimes"
        title={runtimesTitle}
        state={useRuntimesState(workspace)}
        onPress={() => open('Runtimes')}
      />
      <MenuRow
        symbol="autopilots"
        title={autopilotsTitle}
        state={useAutopilotsState(workspace)}
        current={place === 'Autopilots'}
        onPress={() => onPlace('Autopilots')}
      />
      <MenuRow
        symbol="settings"
        title={settingsTitle}
        state={connection === undefined ? 'unknown' : { parts: [connection] }}
        onPress={() => open('Settings')}
      />
    </>
  );
};

const styles = StyleSheet.create({ screen: { flex: 1 }, card: { position: 'absolute' } });
