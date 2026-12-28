import { useAtomValue } from '@effect/atom-react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import type { ReactNode } from 'react';
import { homeOf } from '../home';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { sessionView } from '../session';

/**
 * Every screen that chooses a server renders inside this. The phone has one server at a time and signing out is the only
 * way to leave it. So the screen hands over to the places with an account to show, its sign-in ended included, and while a
 * sign-out runs, which the places tell of. They draw Welcome without this, or they would hand over to themselves.
 */
export const BeforeSignIn = ({ children }: { readonly children: ReactNode }) => {
  const view = useAtomValue(sessionView);
  if (!AsyncResult.isSuccess(view)) return <NothingYet />;
  return homeOf(view.value) === 'Places' ? <Replace to="Places" /> : children;
};
