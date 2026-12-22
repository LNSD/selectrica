import { Option } from 'effect';
import type { Copy, Listed, Snapshot, WorkspaceView } from '../../src/services/workspace';

type Ready = Extract<WorkspaceView, { status: 'ready' }>;

// Checked by `just check`, never run: a chosen workspace always comes with the loaded copy it was chosen from. If a
// view starts to accept a choice without one, its expectation goes unused and tsc fails.
export const choicesWithoutCopy = (ready: Ready, loaded: Snapshot, copy: Copy, listed: Listed) => {
  const chosen = Option.some(listed);

  const unchosen: Snapshot = { copy, chosen: Option.none() };
  const chosenFromCopy: Snapshot = { copy, chosen };
  const nothingLoaded: Ready = { ...ready, snapshot: Option.none() };

  // @ts-expect-error: a choice needs its copy.
  const noCopy: Snapshot = { chosen };
  // @ts-expect-error: dropping the copy of a loaded snapshot cannot keep its choice.
  const droppedCopy: Snapshot = { ...loaded, copy: undefined };
  // @ts-expect-error: a view with nothing loaded has no place for a choice.
  const choiceBeside: Ready = { ...ready, snapshot: Option.none(), chosen };

  return { unchosen, chosenFromCopy, nothingLoaded, noCopy, droppedCopy, choiceBeside };
};
