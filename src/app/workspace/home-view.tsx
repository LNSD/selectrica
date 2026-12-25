import { CommonActions, useNavigation, useRoute } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useEffect } from 'react';
import { Waiting } from '../../design/busy';
import type { Listed } from '../../services/workspace';
import { Replace } from '../replace';
import { loadingWorkspacesText } from './messages';
import { WorkspacePage } from './page';

/** Puts Home under this screen when a link opened it with none open, so Back leads there. */
const useHomeUnder = () => {
  const navigation = useNavigation();
  const { key } = useRoute();
  useEffect(() => {
    const state = navigation.getState();
    if (state === undefined) return;
    const { index, routes } = state;
    const at = routes.findIndex((route) => route.key === key);
    if (at === -1 || routes.some(({ name }) => name === 'Home')) return;
    const open = routes.map(({ name, key, params }) => ({ name, key, params }));
    navigation.dispatch(
      CommonActions.reset({
        index: index + 1,
        routes: [...open.slice(0, at), { name: 'Home' }, ...open.slice(at)],
      }),
    );
  }, [navigation, key]);
};

/**
 * One view of the chosen workspace that Home opens, under the same bar, with Home under it however it was opened. A first
 * workspace list still loading is waited for. With no workspace to show, Home takes its place and says why.
 */
export const HomeView = ({
  notice,
  children,
}: {
  readonly notice: ReactNode;
  readonly children: (workspace: Listed) => ReactNode;
}) => {
  useHomeUnder();
  return (
    <WorkspacePage
      notice={notice}
      without={({ snapshot, refreshing }) =>
        Option.isNone(snapshot) && refreshing ? (
          <Waiting mode="area" text={loadingWorkspacesText} />
        ) : (
          <Replace to="Home" />
        )
      }
    >
      {children}
    </WorkspacePage>
  );
};
