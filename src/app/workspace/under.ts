import { CommonActions, useNavigation, useRoute } from '@react-navigation/native';
import { useEffect } from 'react';

/** The screens that lead to a view of the workspace. */
export type Under = 'Home' | 'Team' | 'Autopilots';

/** The screens about one autopilot, which lead to an agent or the computers with no Team home between. */
const leadsOn: ReadonlySet<string> = new Set(['Autopilot', 'AutopilotRuns']);

/** What Back passes from a view Team home opens. */
export const underTeamViews: ReadonlyArray<Under> = ['Home', 'Team'];

/**
 * Puts the screens of `names` that are not open yet under this one, in that order, as when a link opened it, so Back leads
 * through them to Home. One already open is never added again, and none is added anywhere above the page of an autopilot,
 * which leads to these screens itself, so Back returns the way the person came.
 */
export const useUnder = (names: ReadonlyArray<Under>) => {
  const navigation = useNavigation();
  const { key } = useRoute();
  useEffect(() => {
    const state = navigation.getState();
    if (state === undefined) return;
    const { index, routes } = state;
    const at = routes.findIndex((route) => route.key === key);
    const missing = names.filter((name) => !routes.some((route) => route.name === name));
    if (at === -1 || missing.length === 0) return;
    if (routes.slice(0, at).some(({ name }) => leadsOn.has(name))) return;
    const open = routes.map(({ name, key, params }) => ({ name, key, params }));
    navigation.dispatch(
      CommonActions.reset({
        index: index + missing.length,
        routes: [...open.slice(0, at), ...missing.map((name) => ({ name })), ...open.slice(at)],
      }),
    );
  }, [navigation, key, names]);
};
