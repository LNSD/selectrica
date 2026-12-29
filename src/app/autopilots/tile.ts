import type { TileState } from '../../design/menu-tile';
import type { KeptAutopilot } from '../../services/autopilots';
import { tileText } from './messages';
import { isActive, lastRunOf, markOf, nextOf, type Reading } from './standing';

/** The latest or the soonest of `times`, undefined with none. */
const pick = (choose: (...times: ReadonlyArray<number>) => number, times: ReadonlyArray<number>) =>
  times.length === 0 ? undefined : choose(...times);

/**
 * The state of the autopilots in the full menu and under the place's title: the first of these that applies. What needs
 * a person comes first, and nothing is said to be well while an autopilot is late, held back, or in a state this app
 * could not read. A list that may be out of date says nothing of now: neither what runs, nor what is late, nor what is
 * next.
 */
export const tileLine = (
  {
    autopilots,
    unreadable,
  }: {
    readonly autopilots: ReadonlyArray<KeptAutopilot>;
    readonly unreadable: number;
  },
  reading: Reading,
): TileState => {
  const { now, stale, heldUntil } = reading;
  const total = autopilots.length + unreadable;
  if (total === 0) return { parts: [tileText.none] };

  const marked = (mark: ReturnType<typeof markOf>) =>
    autopilots.filter((autopilot) => markOf(autopilot, reading) === mark);
  const failed = marked('failed').length;
  const stopped = marked('stopped').length;
  if (failed > 0)
    return {
      parts: [tileText.failed(failed), ...(stopped > 0 ? [tileText.stopped(stopped)] : [])],
      mark: 'failed',
    };
  if (stopped > 0) return { parts: [tileText.stopped(stopped)], mark: 'stopped' };

  const [running, ...others] = stale ? [] : marked('running');
  if (running !== undefined)
    return {
      parts:
        others.length === 0
          ? [tileText.running, running.title]
          : [tileText.runningCount(others.length + 1)],
      mark: 'running',
    };

  const active = autopilots.filter(isActive);
  const upcoming = active.map((autopilot) => nextOf(autopilot, reading));
  if (heldUntil !== undefined && upcoming.some((next) => next?.kind === 'held'))
    return { parts: [tileText.waiting, tileText.until(heldUntil, now)], mark: 'held' };

  const soonest = stale
    ? undefined
    : pick(
        Math.min,
        upcoming.flatMap((next) => (next?.kind === 'due' ? [next.at] : [])),
      );
  const next = soonest === undefined ? [] : [tileText.next(soonest, now)];
  const late = marked('late').length;
  if (late > 0) return { parts: [tileText.late(late), ...next], mark: 'late' };

  const runs = active.map(lastRunOf);
  if (unreadable > 0 || marked('unknown').length > 0 || runs.includes('untold'))
    return { parts: [tileText.total(total)] };
  if (active.length === 0) return { parts: [tileText.paused(total)], mark: 'paused' };

  if (active.some(({ nextRunAt }) => nextRunAt !== undefined)) {
    // One that was skipped or has not run yet did not run, so it is only counted.
    // So is every one once a next run's time has passed: only a newer list says whether that run came.
    const allRan =
      runs.every((run) => run === 'made-issue' || run === 'finished') &&
      (stale || upcoming.every((next) => next?.kind !== 'passed'));
    return {
      parts: [allRan ? tileText.allRan : tileText.active(active.length), ...next],
      mark: 'ran',
    };
  }
  const latest = pick(
    Math.max,
    active.flatMap(({ lastRunAt }) => lastRunAt ?? []),
  );
  return {
    parts: [
      tileText.active(active.length),
      ...(latest === undefined ? [] : [tileText.lastRan(latest, now)]),
    ],
    mark: 'ran',
  };
};
