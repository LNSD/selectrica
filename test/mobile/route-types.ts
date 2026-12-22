import { type StaticParamList, useNavigation } from '@react-navigation/native';
import { expectTypeOf } from 'vitest';
import { rootStack } from '../../src/app/navigator';

// Checked by `just check`, never run: a call to a route that does not exist, or with the wrong parameters, fails tsc
// (adr-017 decision 2). If the route types loosen, an expectation below goes unused and tsc fails.
export const wrongRoutes = () => {
  const navigation = useNavigation();
  // @ts-expect-error: no screen is called Settings.
  navigation.navigate('Settings');
  // @ts-expect-error: About takes no parameters.
  navigation.navigate('About', { tab: 1 });
};

/** Checked the same way: the routes of a root stack are the app's own and the extra screens it is given. */
export const extraRoutes = () => {
  const extra = { Fixture: { screen: () => null, linking: 'fixture' } };
  const stack = rootStack(extra);
  expectTypeOf<
    Exclude<keyof StaticParamList<typeof stack>, keyof ReactNavigation.RootParamList>
  >().toEqualTypeOf<'Fixture'>();
  // @ts-expect-error: an extra screen is in the route types only when it is supplied.
  rootStack<typeof extra>();
};
