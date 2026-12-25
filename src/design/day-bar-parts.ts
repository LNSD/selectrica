import type { Member } from './palette';
import { space } from './space';

// How tall each part of a day's bar is (adr-016 decision 21), apart from the drawing so it can be checked by number.

/** What happened on one day: how many in all, and how many of those failed. */
export interface DayCount {
  readonly total: number;
  readonly failed: number;
}

/** The height every bar is drawn in, and the gap that sets a failed part apart from what is under it. */
export const plotHeight = 48;
export const partGap = space[1];

/** The least height of a part that counts something, and the height of the stub, which counts nothing. */
const leastPart = 4;
const stubHeight = 2;

/** The colour of each kind of part. Each is measured as a non-text mark on every surface. */
export const partColor = {
  failed: 'failed',
  rest: 'textPrimary',
  stub: 'controlOutline',
} as const satisfies { readonly [kind: string]: Member };

export interface BarPart {
  readonly kind: keyof typeof partColor;
  readonly height: number;
}

const stub: BarPart = { kind: 'stub', height: stubHeight };

/**
 * The parts of a day's bar from the top down, with `partGap` between them. The bar's whole height is in proportion to
 * `highest`, the highest total of the list, but no part is drawn below the least that can be seen. A day on which
 * everything failed stands on a stub, so its failed part is set apart by the gap like any other.
 */
export const barParts = ({ total, failed }: DayCount, highest: number): ReadonlyArray<BarPart> => {
  if (total <= 0) return [stub];
  const height = (total / highest) * plotHeight;
  if (failed <= 0) return [{ kind: 'rest', height: Math.max(leastPart, height) }];
  const drawn = height - partGap;
  const share = (failed / total) * drawn;
  const room = drawn - (failed < total ? leastPart : stubHeight);
  // On a very short bar the room is under the least height, and the least height wins.
  const cap = Math.max(leastPart, Math.min(share, room));
  return [
    { kind: 'failed', height: cap },
    failed < total ? { kind: 'rest', height: Math.max(leastPart, drawn - cap) } : stub,
  ];
};
