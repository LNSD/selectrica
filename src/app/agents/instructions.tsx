import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Data, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { useState } from 'react';
import { TextAction } from '../../design/link';
import { Panel } from '../../design/panel';
import { Text } from '../../design/text';
import { startOf } from '../../design/text-start';
import { appRuntime } from '../../runtime/runtime';
import {
  type InstructionsOf,
  type InstructionsRead,
  openInstructions,
} from '../../services/agent-instructions';
import { type Kept, readsInstructions } from '../../services/agents';
import { type Place, placeKey } from '../../services/workspace-list';
import { PartNotLoaded, PartNotUpdated } from '../request-state/part-not-loaded';
import { openPrompt } from '../session';
import { isBlank } from './details';
import { detailText, instructionsTexts, leftOutTexts, olderInstructionsTexts } from './messages';
import type { ShownList } from './saved-copy';
import { Section } from './section';
import type { useAgentsOf } from './view';

/** Whose instructions are read, equal by value so a re-render reads the same ones. */
class InstructionsKey extends Data.Class<InstructionsOf> {}

/** The read of one agent's instructions. Leaving its page stops the request. */
const instructionsOf = Atom.family((of: InstructionsKey) =>
  appRuntime.atom(Stream.unwrap(openInstructions(of))),
);

const starting: InstructionsRead = {
  loading: true,
  failure: Option.none(),
  heldUntil: Option.none(),
  tryAgain: () => {},
};
/** In place of a read that nothing asks for. */
const noRead = Atom.make(AsyncResult.initial<InstructionsRead>());

/** The read of the instructions of an agent whose list does not give them; undefined for any other, which asks for nothing. */
export const useInstructionsRead = (
  place: Place | undefined,
  agent: Kept | undefined,
): InstructionsRead | undefined => {
  const key =
    place === undefined || agent === undefined || !readsInstructions(agent)
      ? undefined
      : new InstructionsKey({
          place: placeKey(place),
          workspace: place.workspace,
          agent: agent.id,
        });
  const result = useAtomValue(key === undefined ? noRead : instructionsOf(key));
  if (key === undefined) return undefined;
  return AsyncResult.isSuccess(result) ? result.value : starting;
};

/** Instructions read apart from the list, as one more list the page's date speaks for: they may be older than it. */
export const shownInstructions = (
  agent: Kept | undefined,
  read: InstructionsRead | undefined,
  { ready, savedCopy }: ReturnType<typeof useAgentsOf>,
): ReadonlyArray<ShownList> =>
  ready === undefined ||
  read === undefined ||
  typeof agent?.instructions !== 'string' ||
  agent.instructionsReadAt === undefined
    ? []
    : [
        {
          ready,
          savedCopy: savedCopy || Option.isSome(read.failure),
          loadedAt: agent.instructionsReadAt,
        },
      ];

/** What an agent is told to do, or why it is not here. About says that there are none. */
export const AgentInstructions = ({
  agent,
  read,
}: {
  readonly agent: Kept;
  readonly read: InstructionsRead | undefined;
}) => {
  const prompt = useAtomSet(openPrompt);
  const { instructions } = agent;
  if (isBlank(instructions) || (instructions === undefined && read === undefined)) return null;
  const part =
    read === undefined
      ? undefined
      : { ...read, onTryAgain: read.tryAgain, onSignInAgain: () => prompt() };
  if (typeof instructions === 'string')
    return (
      <Section title={detailText.instructions}>
        <InstructionsText text={instructions.trim()} />
        {/* The connection notice and the date at the top say the rest. */}
        {part === undefined || Option.isNone(part.failure) ? null : (
          <PartNotUpdated {...part} texts={olderInstructionsTexts} />
        )}
      </Section>
    );
  return (
    <Section title={detailText.instructions}>
      {part === undefined ? (
        <Text color="textSecondary">{leftOutTexts.notOnPhone}</Text>
      ) : (
        <PartNotLoaded
          {...part}
          texts={instructions === undefined ? instructionsTexts : leftOutTexts}
          placeholder={<Text color="textSecondary">{instructionsTexts.loading}</Text>}
        />
      )}
    </Section>
  );
};

/** The first lines of the instructions, and the rest once asked for. */
const InstructionsText = ({ text }: { readonly text: string }) => {
  const [all, setAll] = useState(false);
  const start = all ? undefined : startOf(text);
  return (
    <>
      <Panel>
        <Text numberOfLines={start?.lines}>{start?.text ?? text}</Text>
      </Panel>
      {start === undefined ? null : (
        <TextAction label={detailText.showAll} onPress={() => setAll(true)} />
      )}
    </>
  );
};
