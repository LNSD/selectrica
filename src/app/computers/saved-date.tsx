import { Option } from 'effect';
import { SavedDate } from '../request-state/saved-data';
import { loadedText } from '../workspace/messages';
import type { WorkspaceAgents } from './view';

/**
 * When the shown computers were loaded, only while they may be out of date. The agents on them are shown too, so the
 * date shows once either list has stopped being current, and is then the older one's.
 */
export const ComputersDate = ({
  loadedAt,
  savedCopy,
  refreshing,
  agents,
  now,
}: {
  readonly loadedAt: number;
  readonly savedCopy: boolean;
  readonly refreshing: boolean;
  readonly agents: WorkspaceAgents;
  readonly now: number;
}) => {
  const agentsLoadedAt = Option.match(agents.copy, {
    onNone: () => loadedAt,
    onSome: (copy) => copy.loadedAt,
  });
  return (
    <SavedDate
      stale={savedCopy || (Option.isSome(agents.copy) && agents.savedCopy)}
      loadTime={loadedText(Math.min(loadedAt, agentsLoadedAt), now)}
      refreshing={refreshing}
    />
  );
};
