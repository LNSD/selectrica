import type { TileState } from '../../design/menu-tile';
import type { KeptAutopilot } from '../../services/autopilots';
import { summaryText } from './messages';
import { groupOf, markOf, type Reading } from './standing';

/**
 * The line under the list's title: how many there are of each kind, what needs a person first. Each autopilot is counted
 * once, under the first that applies. A list that may be out of date does not say what runs.
 */
export const summaryLine = (
  {
    autopilots,
    unreadable,
  }: {
    readonly autopilots: ReadonlyArray<KeptAutopilot>;
    readonly unreadable: number;
  },
  reading: Reading,
): TileState => {
  const kindOf = (autopilot: KeptAutopilot) => {
    const mark = markOf(autopilot, reading);
    if (mark === 'failed' || mark === 'stopped' || mark === 'late') return mark;
    if (mark === 'running' && !reading.stale) return mark;
    const group = groupOf(autopilot);
    if (group === 'paused') return group;
    return group === 'next-up' ? 'scheduled' : 'onRequest';
  };
  const kinds = autopilots.map(kindOf);
  const [first, ...others] = [
    ...(['failed', 'stopped', 'late', 'running', 'scheduled', 'onRequest', 'paused'] as const).map(
      (kind) => ({ say: summaryText[kind], count: kinds.filter((of) => of === kind).length }),
    ),
    { say: summaryText.notShown, count: unreadable },
  ]
    .filter(({ count }) => count > 0)
    .map(({ say, count }) => say(count));
  return { parts: first === undefined ? [summaryText.none] : [first, ...others] };
};
