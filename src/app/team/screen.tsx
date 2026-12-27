import { useNavigation } from '@react-navigation/native';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { MenuTiles } from '../../design/menu-tile';
import { space } from '../../design/space';
import { partGap, partWidths } from '../../design/tile-layout';
import { AgentsButton } from '../agents/button';
import { RuntimesButton } from '../computers/button';
import { NothingYet } from '../launch-screen';
import { SignedIn } from '../signed-in';
import { SkillsButton } from '../skills/button';
import { SquadsButton } from '../squads/button';
import { HomeView } from '../workspace/home-view';
import { useContentWidth } from '../workspace/page';
import type { Under } from '../workspace/under';
import { Summary } from './parts';
import { useTeam } from './view';

const under: ReadonlyArray<Under> = ['Home'];

/**
 * Team home, opened from Home under the same bar (prd-007, "Choose a workspace and read its agents"): who needs a person,
 * what is going on, then the ways into the lists. It shows what those lists hold and asks for nothing.
 */
export default function TeamHome() {
  return (
    <SignedIn>
      {({ notice, now }) => (
        <HomeView under={under} notice={notice}>
          {({ id }) => <Content workspace={id} now={now} />}
        </HomeView>
      )}
    </SignedIn>
  );
}

const Content = ({ workspace, now }: { readonly workspace: WorkspaceId; readonly now: number }) => {
  const navigation = useNavigation();
  const width = useContentWidth();
  const { fontScale } = useWindowDimensions();
  const view = useTeam(workspace);
  // The tiles wait too, so that the summary does not push them down as it comes.
  if (!view.isRead) return <NothingYet />;

  const widths = partWidths({ width, fontScale });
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
