import type { ReadyList } from '../../services/workspace-list';
import { SavedDate, useMayBeStale } from '../request-state/saved-data';
import { loadedText } from '../workspace/messages';

/** A list a screen shows, as its hook reads it, and when what is shown of it was loaded. */
export interface ShownList {
  readonly ready: ReadyList<unknown>;
  readonly savedCopy: boolean;
  readonly loadedAt: number;
}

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
  const allStale = useMayBeStale(false);
  const stale = lists.filter(({ savedCopy }) => allStale || savedCopy);
  return (
    <SavedDate
      stale={stale.length > 0}
      loadTime={loadedText(Math.min(...stale.map(({ loadedAt }) => loadedAt)), now)}
      refreshing={stale.some(({ ready }) => ready.refreshing)}
    />
  );
};
