import { DatedLine } from '../../design/dated-line';
import type { AgentsView, Copy } from '../../services/agents';
import { refreshingText } from '../request-state/messages';
import { loadedText } from '../workspace/messages';
import { useSavedCopy } from './view';

/** When the shown agents were loaded, only while they are a saved copy rather than the current list. */
export const SavedCopyLine = ({
  ready,
  copy,
  now,
}: {
  readonly ready: Extract<AgentsView, { status: 'ready' }>;
  readonly copy: Copy;
  readonly now: number;
}) =>
  useSavedCopy(ready) ? (
    <DatedLine
      loadTime={loadedText(copy.loadedAt, now)}
      refreshing={ready.refreshing}
      taskText={refreshingText}
    />
  ) : null;
