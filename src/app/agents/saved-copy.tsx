import { DatedLine } from '../../design/dated-line';
import type { AgentsView, Copy } from '../../services/agents';
import { refreshingText } from '../request-state/messages';
import { loadedText } from '../workspace/messages';
import { useSavedCopy } from './view';

/** When the shown agents were loaded, only while they are a saved copy rather than the current list. */
export const SavedCopyLine = ({
  ready,
  copy,
}: {
  readonly ready: Extract<AgentsView, { status: 'ready' }>;
  readonly copy: Copy;
}) =>
  useSavedCopy(ready) ? (
    <DatedLine
      loadTime={loadedText(copy.loadedAt, Date.now())}
      refreshing={ready.refreshing}
      taskText={refreshingText}
    />
  ) : null;
