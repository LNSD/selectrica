import { Option } from 'effect';
import type { ReadyList } from '../../services/workspace-list';
import { SavedDate, useMayBeStale } from '../request-state/saved-data';
import { loadedText } from '../workspace/messages';
import type { WorkView } from './work-view';

/** A list a screen shows, as its hook reads it, and when what is shown of it was loaded. */
export interface ShownList {
  readonly ready: ReadyList<unknown>;
  readonly savedCopy: boolean;
  readonly loadedAt: number;
}

/** What a hook read, as a list the date speaks for; none while the phone holds no copy of it. */
export const shownList = ({
  ready,
  savedCopy,
}: {
  readonly ready: ReadyList<{ readonly loadedAt: number }> | undefined;
  readonly savedCopy: boolean;
}): ReadonlyArray<ShownList> =>
  ready === undefined || Option.isNone(ready.copy)
    ? []
    : [{ ready, savedCopy, loadedAt: ready.copy.value.loadedAt }];

/** The tasks as one more list the date speaks for, while the rows show any of it. */
export const shownTasks = ({
  ready,
  savedCopy,
  copy,
}: WorkView['tasks']): ReadonlyArray<ShownList> =>
  ready === undefined || copy === undefined ? [] : [{ ready, savedCopy, loadedAt: copy.loadedAt }];

/** Those of the lists that are not current, and when the oldest of them loaded: undefined while all are current. */
export const useStaleLists = (lists: ReadonlyArray<ShownList>) => {
  const allStale = useMayBeStale(false);
  const stale = lists.filter(({ savedCopy }) => allStale || savedCopy);
  return stale.length === 0
    ? undefined
    : { lists: stale, loadedAt: Math.min(...stale.map(({ loadedAt }) => loadedAt)) };
};

/**
 * When the shown lists were loaded, only while one of them is a saved copy rather than the current list: the oldest of
 * those, so the date holds for all that is shown.
 */
export const SavedCopyLine = ({
  lists,
  now,
}: {
  readonly lists: ReadonlyArray<ShownList>;
  readonly now: number;
}) => {
  const stale = useStaleLists(lists);
  return (
    <SavedDate
      stale={stale !== undefined}
      loadTime={stale === undefined ? '' : loadedText(stale.loadedAt, now)}
      refreshing={stale?.lists.some(({ ready }) => ready.refreshing) ?? false}
    />
  );
};
