import type { AgentsView, Copy } from '../../services/agents';
import { SavedDate } from '../request-state/saved-data';
import { loadedText } from '../workspace/messages';
import { useAgentsOf } from './view';

/** When the shown agents were loaded, only while they are a saved copy rather than the current list. */
export const SavedCopyLine = ({
  ready,
  copy,
  now,
}: {
  readonly ready: Extract<AgentsView, { status: 'ready' }>;
  readonly copy: Copy;
  readonly now: number;
}) => (
  <SavedDate
    stale={useAgentsOf(ready.workspace).savedCopy}
    loadTime={loadedText(copy.loadedAt, now)}
    refreshing={ready.refreshing}
  />
);
