import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useIsFocused } from '@react-navigation/native';
import { Data, Effect, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { AccountId } from '../../client/account';
import type { AgentId } from '../../client/agents';
import type { ChatId } from '../../client/chats';
import type { FileId } from '../../client/files';
import type { FileCopy } from '../../client/image';
import { LiveConnection } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import { appRuntime } from '../../runtime/runtime';
import { ChatAgents } from '../../services/chat-agents';
import {
  ChatDrafts,
  type Draft,
  isUnderWay,
  type Outgoing,
  type TakingOut,
  type UnsentState,
} from '../../services/chat-drafts';
import { ChatImages, type ImageNow } from '../../services/chat-images';
import { type OpenChat, openChat } from '../../services/chat-page';
import type { Quote } from '../../services/chat-quotes';
import { ChatList } from '../../services/chats';
import type { Place, PlaceId } from '../../services/workspace-list';
import { makeListHook } from '../request-state/list-view';
import { isRefused } from '../request-state/refusal';

const useChatList = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(ChatList, ({ view }) => view))),
);

const nobodyWorks: ReadonlySet<ChatId> = new Set();

/** The conversations of the workspace a screen names, and whether the server refuses them to this person. */
export const useChatsOf = (workspace: WorkspaceId | undefined) => {
  const { ready, savedCopy, isLive } = useChatList(workspace);
  const copy = ready === undefined ? undefined : Option.getOrUndefined(ready.copy);
  const isCurrent = isLive && ready?.restored === false && Option.isNone(ready.failure);
  return {
    ready,
    /** Whether the copy may be out of date, before what the connection says. */
    stale: savedCopy || ready?.restored === true,
    refused: ready !== undefined && isRefused(ready.failure),
    copy,
    /** Those an agent works in, which the phone knows only while it is connected and the list loads. */
    working: isCurrent && copy !== undefined ? copy.working : nobodyWorks,
  };
};

const chatAgents = appRuntime.atom(Stream.unwrap(Effect.map(ChatAgents, ({ view }) => view)));

/** The agent a conversation is with, archived or not, undefined while the phone does not know it. */
export const useAgentOf = (workspace: WorkspaceId) => {
  const named = AsyncResult.getOrElse(useAtomValue(chatAgents), () => undefined);
  const agents = named?.workspace === workspace ? named.agents : [];
  return (id: AgentId | undefined) => agents.find((agent) => agent.id === id);
};

/** What the place does by itself as it opens. */
export const reloadChats = appRuntime.fn(() => Effect.flatMap(ChatList, ({ refresh }) => refresh));
/** The same because the person asks, which also dials at once when live updates are waiting to reconnect. */
const loadAsked = Effect.gen(function* () {
  yield* (yield* LiveConnection).reconnectNow;
  return yield* (yield* ChatList).refresh;
});
export const tryChatsAgain = appRuntime.fn(() => loadAsked);
/** The person's pull, apart from the others so that the indicator turns for it alone. */
export const pullChats = appRuntime.fn(() => loadAsked);

interface Where {
  readonly environment: Place['owner']['environment'];
  readonly account: AccountId;
  readonly workspace: WorkspaceId;
  readonly generation: number;
}
/** A place, equal by value, so a re-render reads the same one and another place never does. */
class At extends Data.Class<Where> {}
/** Which conversation, and where, equal by value too. */
class Of extends Data.Class<Where & { readonly id: ChatId }> {}

const whereOf = ({ owner: { environment, account }, workspace, generation }: PlaceId): Where => ({
  environment,
  account,
  workspace,
  generation,
});
const keyOf = (place: PlaceId, id: ChatId) => new Of({ ...whereOf(place), id });
const placeOf = ({ environment, account, workspace, generation }: Where): PlaceId => ({
  owner: { environment, account },
  workspace,
  generation,
});

// Read while a screen shows it. Leaving it unread stops its requests, so no late reply has a page to reach.
const opened = Atom.family((of: Of) =>
  appRuntime.atom(Stream.unwrap(openChat(placeOf(of), of.id))),
);

/** The messages of a conversation, undefined until the phone was asked for those it holds. */
export const useOpenChat = (place: PlaceId, id: ChatId) => {
  const result = useAtomValue(opened(keyOf(place, id)));
  return AsyncResult.isSuccess(result) ? result.value : undefined;
};

const drafts = Atom.family((of: Of) =>
  appRuntime.atom(Stream.unwrap(Effect.map(ChatDrafts, ({ draft }) => draft(placeOf(of), of.id)))),
);
const outgoing = Atom.family((of: Of) =>
  appRuntime.atom(
    Stream.unwrap(Effect.map(ChatDrafts, (service) => service.outgoing(placeOf(of), of.id))),
  ),
);
const unsent = Atom.family((at: At) =>
  appRuntime.atom(Stream.unwrap(Effect.map(ChatDrafts, (drafts) => drafts.unsent(placeOf(at))))),
);
const nothingUnsent: ReadonlyMap<ChatId, UnsentState> = new Map();
/**
 * What a conversation of a place waits on, the first that applies of: a message that did not go, the agent at work in it,
 * and something written there. `working` is that of `useChatsOf`.
 */
export const useChatState = (place: PlaceId, working: ReadonlySet<ChatId>) => {
  const held = AsyncResult.getOrElse(
    useAtomValue(unsent(new At(whereOf(place)))),
    () => nothingUnsent,
  );
  return (id: ChatId): UnsentState | 'working' | undefined => {
    const its = held.get(id);
    return its !== 'not-sent' && working.has(id) ? 'working' : its;
  };
};

interface In {
  readonly place: PlaceId;
  readonly id: ChatId;
}
// Concurrent, as another call would otherwise stop the one that runs. Each changes the draft before it returns, so what is
// sent is what was written last.
const writeDraft = appRuntime.fn(
  ({ place, id, text }: In & { readonly text: string }) =>
    Effect.flatMap(ChatDrafts, ({ write }) => write(place, id, text)),
  { concurrent: true },
);
const quoteInDraft = appRuntime.fn(
  ({ place, id, quote }: In & { readonly quote: Quote }) =>
    Effect.flatMap(ChatDrafts, (drafts) => drafts.quote(place, id, quote)),
  { concurrent: true },
);
const noteInDraft = appRuntime.fn(
  ({ place, id, quote, note }: In & { readonly quote: string; readonly note: string }) =>
    Effect.flatMap(ChatDrafts, (drafts) => drafts.noteQuote(place, id, quote, note)),
  { concurrent: true },
);
const removeFromDraft = appRuntime.fn(
  ({ place, id, quote }: In & { readonly quote: string }) =>
    Effect.flatMap(ChatDrafts, (drafts) => drafts.removeQuote(place, id, quote)),
  { concurrent: true },
);
const writeInDraftAgain = appRuntime.fn(
  ({ place, id, content }: In & { readonly content: string }) =>
    Effect.flatMap(ChatDrafts, (drafts) => drafts.writeAgain(place, id, content)),
  { concurrent: true },
);
const pickImage = appRuntime.fn(
  ({ place, id }: In) => Effect.flatMap(ChatDrafts, (drafts) => drafts.pickImage(place, id)),
  { concurrent: true },
);
const removeImage = appRuntime.fn(
  ({ place, id }: In) => Effect.flatMap(ChatDrafts, (drafts) => drafts.removeImage(place, id)),
  { concurrent: true },
);
const cancelUpload = appRuntime.fn(
  ({ place, id }: In) => Effect.flatMap(ChatDrafts, (drafts) => drafts.cancelUpload(place, id)),
  { concurrent: true },
);
/** `steer` is whether the message goes into the reply that runs. */
interface As extends In {
  readonly steer: boolean;
}
const sendDraft = appRuntime.fn(
  ({ place, id, steer }: As) =>
    Effect.flatMap(ChatDrafts, ({ send }) => send(place, id, { steer })),
  { concurrent: true },
);

const sendDraftChecked = appRuntime.fn(
  ({ place, id, steer }: As) =>
    Effect.flatMap(ChatDrafts, ({ sendChecked }) => sendChecked(place, id, { steer })),
  { concurrent: true },
);
const confirmSent = appRuntime.fn(
  ({ place, id }: In) => Effect.flatMap(ChatDrafts, ({ confirm }) => confirm(place, id)),
  { concurrent: true },
);
const undoSent = appRuntime.fn(
  ({ place, id }: In) => Effect.flatMap(ChatDrafts, ({ undoConfirm }) => undoConfirm(place, id)),
  { concurrent: true },
);

const noDraft: Draft = {
  text: '',
  quotes: [],
  upload: { is: 'idle' },
  standing: { is: 'idle' },
  isReturned: false,
  isAvailable: false,
};
/** What is written in the message field of a conversation, and how to change and send it. */
export const useDraft = (place: PlaceId, id: ChatId) => {
  const result = useAtomValue(drafts(keyOf(place, id)));
  const write = useAtomSet(writeDraft);
  const quote = useAtomSet(quoteInDraft);
  const noteQuote = useAtomSet(noteInDraft);
  const removeQuote = useAtomSet(removeFromDraft);
  const writeAgain = useAtomSet(writeInDraftAgain);
  const pick = useAtomSet(pickImage);
  const remove = useAtomSet(removeImage);
  const cancel = useAtomSet(cancelUpload);
  const send = useAtomSet(sendDraft);
  const sendChecked = useAtomSet(sendDraftChecked);
  const confirm = useAtomSet(confirmSent);
  const undoConfirm = useAtomSet(undoSent);
  return {
    draft: AsyncResult.isSuccess(result) ? result.value : noDraft,
    write: useCallback((text: string) => write({ place, id, text }), [write, place, id]),
    quote: useCallback((its: Quote) => quote({ place, id, quote: its }), [quote, place, id]),
    noteQuote: useCallback(
      (its: string, note: string) => noteQuote({ place, id, quote: its, note }),
      [noteQuote, place, id],
    ),
    removeQuote: useCallback(
      (its: string) => removeQuote({ place, id, quote: its }),
      [removeQuote, place, id],
    ),
    writeAgain: useCallback(
      (content: string) => writeAgain({ place, id, content }),
      [writeAgain, place, id],
    ),
    pickImage: useCallback(() => pick({ place, id }), [pick, place, id]),
    removeImage: useCallback(() => remove({ place, id }), [remove, place, id]),
    cancelUpload: useCallback(() => cancel({ place, id }), [cancel, place, id]),
    send: useCallback((steer: boolean) => send({ place, id, steer }), [send, place, id]),
    sendChecked: useCallback(
      (steer: boolean) => sendChecked({ place, id, steer }),
      [sendChecked, place, id],
    ),
    confirm: useCallback(() => confirm({ place, id }), [confirm, place, id]),
    undoConfirm: useCallback(() => undoConfirm({ place, id }), [undoConfirm, place, id]),
  };
};

const noneOutgoing: Outgoing = {
  sending: Option.none(),
  sentAfter: undefined,
  isSteering: false,
  delivered: [],
  waiting: [],
  steered: new Set(),
  takeOuts: new Map(),
  sends: 0,
  stop: Option.none(),
  requestsEnded: 0,
  returned: new Set(),
  imageNotConfirmed: new Set(),
};
/** The messages of a conversation that the server's history does not show yet. */
export const useOutgoing = (place: PlaceId, id: ChatId) => {
  const result = useAtomValue(outgoing(keyOf(place, id)));
  return AsyncResult.isSuccess(result) ? result.value : noneOutgoing;
};

const takeOutWaiting = appRuntime.fn(
  ({ place, id, message, to }: In & { readonly message: string; readonly to: TakingOut }) =>
    Effect.flatMap(ChatDrafts, ({ takeOut }) => takeOut(place, id, message, to)),
  { concurrent: true },
);
/** Takes a message that waits out of a conversation. */
export const useTakeOut = (place: PlaceId, id: ChatId) => {
  const takeOut = useAtomSet(takeOutWaiting);
  return useCallback(
    (message: string, to: TakingOut) => takeOut({ place, id, message, to }),
    [takeOut, place, id],
  );
};

/** What stops the reply that runs in an open conversation; undefined while none does, as far as the phone knows. */
export const stopOf = (chat: OpenChat | undefined, { sending, stop }: Outgoing) => {
  if (chat === undefined || Option.isNone(chat.working)) return undefined;
  const isBusy = Option.exists(stop, isUnderWay);
  // A message on its way is not among those the stop would give back.
  return {
    onPress: chat.stop,
    isOn: chat.isCurrent && !isBusy && Option.isNone(sending),
    isBusy,
  };
};

/** Which copy of an image, and whose. */
class OfImage extends Data.Class<{
  readonly environment: Place['owner']['environment'];
  readonly account: AccountId;
  readonly id: FileId;
  readonly copy: FileCopy;
}> {}
// Read while its row or its page is there: leaving either stops its load.
const images = Atom.family(({ environment, account, id, copy }: OfImage) =>
  appRuntime.atom(
    Stream.unwrap(
      Effect.map(ChatImages, ({ image }) => image({ environment, account }, { id, copy })),
    ),
  ),
);
const loadImagesAgain = appRuntime.fn(() =>
  Effect.flatMap(ChatImages, ({ loadAgain }) => loadAgain),
);
const loadingImage: ImageNow = { is: 'loading' };
/** An image of a conversation, and what loads it again with every other that failed. */
export const useImage = ({ owner }: Pick<PlaceId, 'owner'>, id: FileId, copy: FileCopy) => {
  const { environment, account } = owner;
  const result = useAtomValue(images(new OfImage({ environment, account, id, copy })));
  const again = useAtomSet(loadImagesAgain);
  return {
    now: AsyncResult.isSuccess(result) ? result.value : loadingImage,
    loadAgain: useCallback(() => again(), [again]),
  };
};

/** Whether the person has this screen before them: nothing over it, and the app in front. */
export const useIsBeforePerson = () => {
  const isFocused = useIsFocused();
  const [isActive, setIsActive] = useState(() => AppState.currentState !== 'background');
  useEffect(() => {
    const change = AppState.addEventListener('change', (state) => setIsActive(state === 'active'));
    return () => change.remove();
  }, []);
  return isFocused && isActive;
};
