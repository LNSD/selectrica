import { useAtomSet } from '@effect/atom-react';
import { Effect, Exit } from 'effect';
import * as Atom from 'effect/reactivity/Atom';
import { useCallback } from 'react';
import type { ChatId } from '../../client/chats';
import { useToast } from '../../design/toast';
import { appRuntime } from '../../runtime/runtime';
import { ChatActions, type ChatVerb, type VerbEnded } from '../../services/chat-actions';
import type { PlaceId } from '../../services/workspace-list';
import { archivedText, deletedText, unarchivedText, undoLabel } from './messages';

// Concurrent, as another call would otherwise stop the wait for the one that runs, and kept alive, as the screen that asked
// may close before it ends. `tell` gets the end of this call: the atom has one result for all that overlap.
const run = appRuntime
  .fn(
    ({
      verb,
      place,
      id,
      tell,
    }: {
      readonly verb: ChatVerb;
      readonly place: PlaceId;
      readonly id: ChatId;
      readonly tell: (ended: VerbEnded) => void;
    }) =>
      Effect.flatMap(ChatActions, (service) => service.run(verb, place, id)).pipe(
        Effect.onExit((exit) =>
          Effect.sync(() => tell(Exit.isSuccess(exit) ? exit.value : 'failed')),
        ),
      ),
    { concurrent: true },
  )
  .pipe(Atom.keepAlive);

/**
 * Does something to a conversation and tells that it was done, with a way back for an archived one. A notice tells of a
 * failure. Whoever asked is told how it ended.
 */
export const useDo = (place: PlaceId) => {
  const start = useAtomSet(run);
  const toast = useToast();
  return useCallback(
    async (verb: ChatVerb, id: ChatId) => {
      const ask = (verb: ChatVerb) =>
        new Promise<VerbEnded>((tell) => start({ verb, place, id, tell }));
      const ended = await ask(verb);
      if (ended !== 'done') return ended;
      if (verb === 'archive')
        toast(archivedText, {
          stays: 8,
          timeLine: true,
          action: {
            label: undoLabel,
            onPress: () => void ask('unarchive'),
          },
        });
      if (verb === 'unarchive') toast(unarchivedText);
      if (verb === 'delete') toast(deletedText);
      return ended;
    },
    [start, place, toast],
  );
};
