import { useAtomValue } from '@effect/atom-react';
import { Data, Effect, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import type { AccountId } from '../client/account';
import type { WorkspaceId } from '../client/workspaces';
import { appRuntime } from '../runtime/runtime';
import type { PartState } from '../services/page-part';
import { openWebApp } from '../services/web-app';
import type { Place, PlaceId } from '../services/workspace-list';

/** Equal by value, so every screen of a place reads the same address. */
class Of extends Data.Class<{
  readonly environment: Place['owner']['environment'];
  readonly account: AccountId;
  readonly workspace: WorkspaceId;
  readonly generation: number;
}> {}

const webApps = Atom.family(({ environment, account, workspace, generation }: Of) =>
  appRuntime.atom(
    Stream.unwrap(openWebApp({ owner: { environment, account }, workspace, generation })),
  ),
);
/** Read in place of one there is nothing to ask for. */
const nothing = appRuntime.atom(Effect.succeed(undefined));

/**
 * Where the server's web app is, as sent; none until it is known, and for a server that names none. Without a `place`
 * nothing is asked.
 */
export const useWebApp = (place: PlaceId | undefined): Option.Option<string> => {
  const read = useAtomValue<
    AsyncResult.AsyncResult<PartState<Option.Option<string>> | undefined, unknown>
  >(
    place === undefined
      ? nothing
      : webApps(
          new Of({
            environment: place.owner.environment,
            account: place.owner.account,
            workspace: place.workspace,
            generation: place.generation,
          }),
        ),
  );
  return Option.flatten(
    (AsyncResult.isSuccess(read) ? read.value?.value : undefined) ?? Option.none(),
  );
};
