import { useAtomMount, useAtomSet, useAtomValue } from '@effect/atom-react';
import { useIsFocused, useRoute } from '@react-navigation/native';
import { Data, Effect, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { useMemo } from 'react';
import type { AccountId } from '../../client/account';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import type { Action } from '../../services/action';
import {
  type ActionAt,
  ActionNotices,
  actionKey,
  type Destination,
} from '../../services/action-notices';
import type { PlaceId } from '../../services/workspace-list';

/** What an action changes, equal by value, so a screen opened again reads the same state. */
class Where extends Data.Class<{
  readonly environment: PlaceId['owner']['environment'];
  readonly account: AccountId;
  readonly workspace: WorkspaceId;
  readonly generation: number;
  readonly target: string;
}> {}

const atOf = ({ environment, account, workspace, generation, target }: Where): ActionAt => ({
  place: { owner: { environment, account }, workspace, generation },
  target,
});

// Concurrent, as another call would otherwise stop the one that runs. Each has made its change before it returns.
const run = appRuntime.fn((step: Effect.Effect<void>) => step, { concurrent: true });

class Attending extends Data.Class<{ readonly key: string; readonly back: Destination }> {}
const attending = Atom.family(({ key, back }: Attending) =>
  appRuntime.atom(Effect.flatMap(ActionNotices, ({ attend }) => attend(key, back))),
);
const nobody = Atom.make(undefined);

/** The atoms of one action, made once beside it: `action` gives the one its service holds. */
export const actionAtoms = <Input, E>(
  action: Atom.Atom<AsyncResult.AsyncResult<Action<Input>, E>>,
) => ({
  action,
  view: Atom.family((where: Where) =>
    appRuntime.atom((get) =>
      Stream.unwrap(Effect.map(get.result(action), ({ view }) => view(atOf(where)))),
    ),
  ),
});

/** Says that this screen, while in front, tells how the action ends. Afterwards a notice does, and leads back to it. */
export const useAttending = (name: string | undefined, at: ActionAt) => {
  const isInFront = useIsFocused();
  const { name: screen, params } = useRoute();
  useAtomMount<unknown>(
    isInFront && name !== undefined
      ? attending(new Attending({ key: actionKey(name, at), back: { screen, params } }))
      : nobody,
  );
};

/**
 * An action on one thing, for the screen of the root stack that shows it: undefined until the phone has said. While the
 * screen is in front, a failure is the screen's to tell. Afterwards a notice does, and leads back to it.
 */
export const useAction = <Input, E>(
  atoms: ReturnType<typeof actionAtoms<Input, E>>,
  { owner: { environment, account }, workspace, generation }: PlaceId,
  target: string,
) => {
  const where = useMemo(
    () => new Where({ environment, account, workspace, generation, target }),
    [environment, account, workspace, generation, target],
  );
  const action = AsyncResult.getOrElse(useAtomValue(atoms.action), () => undefined);
  const view = AsyncResult.getOrElse(useAtomValue(atoms.view(where)), () => undefined);
  const set = useAtomSet(run);
  useAttending(action?.name, atOf(where));
  return useMemo(() => {
    if (action === undefined || view === undefined) return undefined;
    const at = atOf(where);
    return {
      ...view,
      write: (input: Input) => set(action.write(at, input)),
      start: () => set(action.start(at)),
      startChecked: () => set(action.startChecked(at)),
      settle: () => set(action.settle(at)),
    };
  }, [action, view, where, set]);
};
