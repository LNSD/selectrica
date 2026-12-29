import { useNavigation } from '@react-navigation/native';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTiles } from '../../design/menu-tile';
import { space } from '../../design/space';
import { useTextScale } from '../../design/text';
import { partGap, partWidths } from '../../design/tile-layout';
import { AgentsButton } from '../agents/button';
import { RuntimesButton } from '../computers/button';
import { NothingYet } from '../launch-screen';
import { PlaceHeading, PlacePage } from '../places/page';
import { SkillsButton } from '../skills/button';
import { SquadsButton } from '../squads/button';
import { useContentWidth } from '../workspace/page';
import { teamTitle } from './messages';
import { Summary } from './parts';
import { useTeamState } from './state';
import { useTeam } from './view';

/**
 * Team, the place the app opens on (prd-007, "Choose a workspace and read its agents"): who needs a person, what is going
 * on, then the ways into the lists. It shows what those lists hold and asks for nothing.
 */
export default function Team() {
  return (
    <PlacePage heading={({ id }, { now }) => <Heading workspace={id} now={now} />}>
      {({ id }, { now }) => <Content workspace={id} now={now} />}
    </PlacePage>
  );
}

const Heading = ({ workspace, now }: { readonly workspace: WorkspaceId; readonly now: number }) => {
  const state = useTeamState(workspace, now);
  // Lists that may be out of date have their date under it, once.
  const { stale } = useTeam(workspace);
  return <PlaceHeading title={teamTitle} state={stale ? undefined : state} />;
};

const Content = ({ workspace, now }: { readonly workspace: WorkspaceId; readonly now: number }) => {
  const navigation = useNavigation();
  const width = useContentWidth();
  const textScale = useTextScale();
  const view = useTeam(workspace);
  // The tiles wait too, so that the summary does not push them down as it comes. The launch screen waits for the agents
  // alone, so the app opens no later for the rest.
  if (!view.isRead) return view.agents === undefined ? <NothingYet /> : null;

  const widths = partWidths({ width, textScale });
  const menu = widths?.menu ?? width;
  return (
    <View style={widths === undefined ? styles.stacked : styles.beside}>
      <View style={widths === undefined ? undefined : { width: widths.summary }}>
        <Summary view={view} now={now} />
      </View>
      <View style={widths === undefined ? undefined : { width: menu }}>
        <MenuTiles width={menu} groups={2}>
          <AgentsButton workspace={workspace} onPress={() => navigation.navigate('Agents')} />
          <SquadsButton workspace={workspace} onPress={() => navigation.navigate('Squads')} />
          <SkillsButton workspace={workspace} onPress={() => navigation.navigate('Skills')} />
          <RuntimesButton workspace={workspace} onPress={() => navigation.navigate('Runtimes')} />
        </MenuTiles>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  stacked: { gap: space[4] },
  beside: { flexDirection: 'row', alignItems: 'flex-start', gap: partGap },
});
