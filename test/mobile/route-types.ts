import { useNavigation } from '@react-navigation/native';

// Checked by `just check`, never run: a call to a route that does not exist, or with the wrong parameters, fails tsc
// (adr-017 decision 2). If the route types loosen, an expectation below goes unused and tsc fails.
export const wrongRoutes = () => {
  const navigation = useNavigation();
  // @ts-expect-error: no screen is called Settings.
  navigation.navigate('Settings');
  // @ts-expect-error: About takes no parameters.
  navigation.navigate('About', { tab: 1 });
};
