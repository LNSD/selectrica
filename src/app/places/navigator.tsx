import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { autopilotsTitle } from '../autopilots/messages';
import Autopilots from '../autopilots/screen';
import { chatsTitle } from '../chats/messages';
import Chats from '../chats/screen';
import { ScreenBoundary } from '../screen-boundary';
import { teamTitle } from '../team/messages';
import Team from '../team/screen';
import { BarRoom, TabBar } from './bar';
import { Gate } from './gate';
import { openingPlace } from './rules';

/**
 * The app's places: the first screen of the root stack (adr-017 decision 1). Each keeps its scroll, its filter and what it
 * loads while another is current. Back from any but the opening one returns to that one.
 */
export const Places = createBottomTabNavigator({
  initialRouteName: openingPlace,
  backBehavior: 'initialRoute',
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
    Chats: { screen: Chats, options: { title: chatsTitle }, linking: 'workspace/chats' },
    Team: { screen: Team, options: { title: teamTitle }, linking: 'workspace/team' },
    Autopilots: {
      screen: Autopilots,
      options: { title: autopilotsTitle },
      linking: 'workspace/autopilots',
    },
  },
});
