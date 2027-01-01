import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Data, Effect, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { useCallback } from 'react';
import type { AccountId } from '../../client/account';
import type { AgentId } from '../../client/agents';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { NewChat } from '../../services/new-chat';
import type { Place, PlaceId } from '../../services/workspace-list';

/** Where a conversation is about to be started: equal by value, so a re-render reads the same one. */
class Where extends Data.Class<{
  readonly environment: Place['owner']['environment'];
  readonly account: AccountId;
  readonly workspace: WorkspaceId;
  readonly generation: number;
}> {}

const unstarted = Atom.family(({ environment, account, workspace, generation }: Where) =>
  appRuntime.atom(
    Stream.unwrap(
      Effect.map(NewChat, ({ view }) =>
        view({ owner: { environment, account }, workspace, generation }),
      ),
    ),
  ),
);

interface For {
  readonly place: PlaceId;
  readonly agent: AgentId;
}
// Concurrent, as another call would otherwise stop the one that runs. Each has made its change before it returns.
const chooseAgent = appRuntime.fn(
  ({ place, agent }: For) => Effect.flatMap(NewChat, ({ choose }) => choose(place, agent)),
  { concurrent: true },
);
const writeText = appRuntime.fn(
  ({ place, text }: { readonly place: PlaceId; readonly text: string }) =>
    Effect.flatMap(NewChat, ({ write }) => write(place, text)),
  { concurrent: true },
);
const pickImage = appRuntime.fn(
  (place: PlaceId) => Effect.flatMap(NewChat, (chat) => chat.pickImage(place)),
  { concurrent: true },
);
const removeImage = appRuntime.fn(
  (place: PlaceId) => Effect.flatMap(NewChat, (chat) => chat.removeImage(place)),
  { concurrent: true },
);
const cancelUpload = appRuntime.fn(
  (place: PlaceId) => Effect.flatMap(NewChat, (chat) => chat.cancelUpload(place)),
  { concurrent: true },
);
const startChat = appRuntime.fn(
  ({ place, agent }: For) => Effect.flatMap(NewChat, ({ start }) => start(place, agent)),
  { concurrent: true },
);

const startChatChecked = appRuntime.fn(
  ({ place, agent }: For) =>
    Effect.flatMap(NewChat, ({ startChecked }) => startChecked(place, agent)),
  { concurrent: true },
);
const confirmStarted = appRuntime.fn(
  (place: PlaceId) => Effect.flatMap(NewChat, ({ confirm }) => confirm(place)),
  { concurrent: true },
);
const undoStarted = appRuntime.fn(
  (place: PlaceId) => Effect.flatMap(NewChat, ({ undoConfirm }) => undoConfirm(place)),
  { concurrent: true },
);

/** The conversation about to be started in a workspace, undefined until the phone has said, and how to change and start it. */
export const useNewChat = (place: PlaceId) => {
  const {
    owner: { environment, account },
    workspace,
    generation,
  } = place;
  const result = useAtomValue(
    unstarted(new Where({ environment, account, workspace, generation })),
  );
  const choose = useAtomSet(chooseAgent);
  const write = useAtomSet(writeText);
  const pick = useAtomSet(pickImage);
  const remove = useAtomSet(removeImage);
  const cancel = useAtomSet(cancelUpload);
  const start = useAtomSet(startChat);
  const startChecked = useAtomSet(startChatChecked);
  const confirm = useAtomSet(confirmStarted);
  const undoConfirm = useAtomSet(undoStarted);
  return {
    unstarted: AsyncResult.isSuccess(result) ? result.value : undefined,
    choose: useCallback((agent: AgentId) => choose({ place, agent }), [choose, place]),
    write: useCallback((text: string) => write({ place, text }), [write, place]),
    pickImage: useCallback(() => pick(place), [pick, place]),
    removeImage: useCallback(() => remove(place), [remove, place]),
    cancelUpload: useCallback(() => cancel(place), [cancel, place]),
    start: useCallback((agent: AgentId) => start({ place, agent }), [start, place]),
    startChecked: useCallback(
      (agent: AgentId) => startChecked({ place, agent }),
      [startChecked, place],
    ),
    confirm: useCallback(() => confirm(place), [confirm, place]),
    undoConfirm: useCallback(() => undoConfirm(place), [undoConfirm, place]),
  };
};
