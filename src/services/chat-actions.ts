import { Context, Effect, Fiber, Layer } from 'effect';
import {
  archiveChat,
  type Chat,
  ChatId,
  deleteChat,
  longestTitle,
  pinChat,
  readChatWork,
  renameChat,
} from '../client/chats';
import type { ClientFailure } from '../client/failure';
import type { ClientServices } from '../client/services';
import { type Action, makeAction } from './action';
import type { ActionAt } from './action-notices';
import { ChatDrafts } from './chat-drafts';
import { ChatTranscripts } from './chat-transcripts';
import { type ChatChange, ChatList } from './chats';
import type { PlaceId } from './workspace-list';

/** What a tap or a swipe does to a conversation, with nothing to enter. */
export type ChatVerb = 'pin' | 'unpin' | 'archive' | 'unarchive' | 'delete';

/** What each is called where its failure is told. */
export const verbNames: { readonly [V in ChatVerb]: string } = {
  pin: 'Pin a conversation',
  unpin: 'Unpin a conversation',
  archive: 'Archive a conversation',
  unarchive: 'Unarchive a conversation',
  delete: 'Delete a conversation',
};
export const renameName = 'Rename a conversation';

/**
 * How one ended: `failed` covers a change that may have been made too, and a notice tells which. `working` is that nothing
 * was sent, as the agent works in the conversation.
 */
export type VerbEnded = 'done' | 'failed' | 'working';

/** The title a person typed, or undefined while they have typed none, so that the field shows the one it has. */
export type NewTitle = string | undefined;
/** How many characters the server counts in a title, which it trims. */
export const titleLength = (title: string) => [...title.trim()].length;
const isTitle = (title: NewTitle) => {
  const length = titleLength(title ?? '');
  return length > 0 && length <= longestTitle;
};

/**
 * What a person does to a conversation from the list. Each is sent once, whichever way it was asked for, and the list
 * changes when the server says that it was done, never before. After any other end the list loads again, so that it shows
 * what the server has.
 */
export class ChatActions extends Context.Service<
  ChatActions,
  {
    /** Does it, and goes on when the caller leaves. A notice tells of a failure. */
    readonly run: (verb: ChatVerb, place: PlaceId, id: ChatId) => Effect.Effect<VerbEnded>;
    readonly rename: Action<NewTitle>;
  }
>()('chats/ChatActions') {}

export const layer = Layer.effect(
  ChatActions,
  Effect.gen(function* () {
    const list = yield* ChatList;
    const transcripts = yield* ChatTranscripts;
    const drafts = yield* ChatDrafts;
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;

    /** The server has it no more, so the phone stores nothing of it: not its messages, and not what was written there. */
    const lose = (place: PlaceId, id: ChatId, loseDraft = drafts.removeStored) =>
      Effect.all([loseDraft(place, id), list.drop(place, id), transcripts.forget(place, id)], {
        discard: true,
      });
    /** The list after an end that is not success: without one that is gone, and else as the server has it now. */
    const afterFailure =
      (place: PlaceId, id: ChatId) =>
      ({ failure }: ClientFailure) =>
        failure.kind === 'not-found'
          ? lose(place, id)
          : Effect.asVoid(Effect.forkIn(list.refresh, scope));
    /** Sends one change, whose reply `changed` reads what the list is to show from. */
    const changing =
      (
        send: (at: ActionAt, id: ChatId) => Effect.Effect<Chat, ClientFailure, ClientServices>,
        changed: (reply: Chat) => ChatChange,
      ) =>
      (at: ActionAt) => {
        const id = ChatId.make(at.target);
        return send(at, id).pipe(
          Effect.tap((reply) => list.change(at.place, reply, changed(reply))),
          Effect.tapError(afterFailure(at.place, id)),
        );
      };

    const pin = ({ pinned }: { readonly pinned: boolean }) =>
      changing(
        ({ place }, id) => pinChat(place.workspace, id, { pinned }),
        () => ({ isPinned: pinned }),
      );
    const archive = ({ archived }: { readonly archived: boolean }) =>
      changing(
        ({ place }, id) => archiveChat(place.workspace, id, { archived }),
        () => ({ isArchived: archived }),
      );
    const remove = ({ place, target }: ActionAt) => {
      const id = ChatId.make(target);
      return deleteChat(place.workspace, id).pipe(
        // One that is gone already is what was asked for.
        Effect.catchIf(
          ({ failure }) => failure.kind === 'not-found',
          () => Effect.void,
        ),
        // The person deleted it, so what they wrote there goes too, and is not kept to be copied as for one deleted elsewhere.
        Effect.tap(() => lose(place, id, drafts.discard)),
        Effect.tapError(afterFailure(place, id)),
      );
    };

    const makeVerb = (
      verb: ChatVerb,
      send: (at: ActionAt) => Effect.Effect<unknown, ClientFailure, ClientServices>,
    ) =>
      makeAction<null>({
        name: verbNames[verb],
        past: 'done',
        initial: null,
        isReady: () => true,
        isSame: () => true,
        repeats: 'change-nothing',
        send,
      });
    const verbs: { readonly [V in ChatVerb]: Action<null> } = {
      pin: yield* makeVerb('pin', pin({ pinned: true })),
      unpin: yield* makeVerb('unpin', pin({ pinned: false })),
      archive: yield* makeVerb('archive', archive({ archived: true })),
      // The list does not count what is unread in an archived one, so it is asked again.
      unarchive: yield* makeVerb('unarchive', (at) =>
        Effect.tap(archive({ archived: false })(at), () => Effect.forkIn(list.refresh, scope)),
      ),
      delete: yield* makeVerb('delete', remove),
    };

    /** Whether the agent is known to work there. Without an answer the person's word goes. */
    const isWorking = (place: PlaceId, id: ChatId) =>
      readChatWork(place.workspace, id).pipe(
        Effect.map(({ task_id }) => Boolean(task_id)),
        Effect.timeoutOption('3 seconds'),
        Effect.map((work) => work._tag === 'Some' && work.value),
        Effect.orElseSucceed(() => false),
        Effect.provide(client),
      );
    const run = (verb: ChatVerb, place: PlaceId, id: ChatId) =>
      Effect.gen(function* (): Effect.fn.Return<VerbEnded> {
        const at: ActionAt = { place, target: id };
        const action = verbs[verb];
        if (verb === 'archive' && (yield* isWorking(place, id))) return 'working';
        const ended = yield* action.startAndWait(at);
        if (ended.is === 'saved') return 'done';
        // A refusal for too many requests still holds, and is told again: a tap never goes without an answer.
        yield* action.tell(at);
        return 'failed';
      });

    return ChatActions.of({
      run: (verb, place, id) =>
        Effect.flatMap(Effect.forkIn(run(verb, place, id), scope), Fiber.join),
      rename: yield* makeAction<NewTitle>({
        name: renameName,
        past: 'saved',
        initial: undefined,
        isReady: isTitle,
        isSame: (a, b) => a?.trim() === b?.trim(),
        repeats: 'change-nothing',
        send: (at, title) =>
          changing(
            ({ place }, id) => renameChat(place.workspace, id, (title ?? '').trim()),
            (reply) => ({ title: reply.title?.trim() || (title ?? '').trim() }),
          )(at),
      }),
    });
  }),
);
