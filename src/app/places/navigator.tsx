import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { agentsTitle } from '../agents/messages';
import Agents from '../agents/screen';
import { autopilotsTitle } from '../autopilots/messages';
import Autopilots from '../autopilots/screen';
import { chatsTitle } from '../chats/messages';
import Chats from '../chats/screen';
import { runtimesTitle } from '../computers/messages';
import Runtimes from '../computers/screen';
import { ScreenBoundary } from '../screen-boundary';
import { skillsTitle } from '../skills/messages';
import Skills from '../skills/screen';
import { squadsTitle } from '../squads/messages';
import Squads from '../squads/screen';
import { teamTitle } from '../team/messages';
import Team from '../team/screen';
import { BarRoom, TabBar } from './bar';
import { Gate } from './gate';
import { keepPlaceUnderList, openingPlace } from './rules';

/** The second opens the list at its archived chats, and comes before a conversation of that name. */
const chatsLinking = { path: 'workspace/chats', alias: ['workspace/chats/:at(archived)'] };

/**
 * The app's places and the lists the full menu opens: the first screen of the root stack (adr-017 decision 1). Each keeps
 * its scroll, its filter and what it loads while another is current. Back from a place returns to the opening one, and from a
 * list to the place it was opened on.
 */
export const Places = createBottomTabNavigator({
  initialRouteName: openingPlace,
  backBehavior: 'initialRoute',
  UNSTABLE_router: keepPlaceUnderList,
  screenOptions: { headerShown: false },
  tabBar: (props) => <TabBar {...props} />,
  layout: ({ children }) => (
    <Gate>
      <BarRoom>{children}</BarRoom>
    </Gate>
  ),
  screenLayout: ({ children, route }) => (
    // Inside the bar's room, so the bar stays when a place fails.
    <ScreenBoundary screen={route.name}>{children}</ScreenBoundary>
  ),
  screens: {
    Chats: {
      screen: Chats,
      options: { title: chatsTitle },
      linking: chatsLinking,
    },
    Team: { screen: Team, options: { title: teamTitle }, linking: 'workspace/team' },
    Autopilots: {
      screen: Autopilots,
      options: { title: autopilotsTitle },
      linking: 'workspace/autopilots',
    },
    Agents: { screen: Agents, options: { title: agentsTitle }, linking: 'workspace' },
    Squads: { screen: Squads, options: { title: squadsTitle }, linking: 'workspace/squads' },
    Skills: { screen: Skills, options: { title: skillsTitle }, linking: 'workspace/skills' },
    Runtimes: {
      screen: Runtimes,
      options: { title: runtimesTitle },
      linking: 'workspace/runtimes',
    },
  },
});
