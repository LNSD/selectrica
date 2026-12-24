import { DatedLine } from '../../design/dated-line';
import { useToldProblem } from '../connection/view';
import { refreshingText } from './messages';

/**
 * Whether data on screen may be out of date: for the screen's `own` reasons, or because a problem of the connection is
 * told over the screen, which no screen has to know of.
 */
export const useMayBeStale = (own: boolean) => {
  const problem = useToldProblem();
  return own || problem !== undefined;
};

/** When the data on screen was loaded, only while it may be out of date; `stale` is the screen's own reason to say so. */
export const SavedDate = ({
  stale,
  loadTime,
  refreshing,
}: {
  readonly stale: boolean;
  readonly loadTime: string;
  readonly refreshing: boolean;
}) =>
  useMayBeStale(stale) ? (
    <DatedLine loadTime={loadTime} refreshing={refreshing} taskText={refreshingText} />
  ) : null;
