import { space } from './space';

/** Where a tile of a menu stands, which decides its form. */
export interface TilePlace {
  /** Beside another tile. Otherwise it has the row to itself. */
  readonly paired: boolean;
  /** Wide enough for its icon beside its words. Otherwise the icon is above them. */
  readonly beside: boolean;
}

/** The space between tiles, in a row and between rows. */
export const tileGap = space[3];

/** The least width of a tile in two columns, at the default text size. */
const leastPaired = 132;

/** The least width of a tile with its icon beside its words, at the default text size. */
const leastBeside = 280;

/** The least width of the summary of a group, and of the menu beside it, at the default text size. */
const leastPart = 280;

/** The space between the two when they stand side by side. */
export const partGap = space[6];

/**
 * How wide the summary of a group and its menu are side by side in `width`: the menu takes two fifths, or the least it
 * can. Undefined where the two have no room beside each other, and stand one under the other.
 */
export const partWidths = ({
  width,
  fontScale,
}: {
  readonly width: number;
  readonly fontScale: number;
}) => {
  const least = leastPart * fontScale;
  const room = width - partGap;
  if (room < 2 * least) return undefined;
  const menu = Math.max(least, Math.floor(room * 0.4));
  return { summary: room - menu, menu };
};

/**
 * The places of `count` tiles in a menu `width` wide: two columns while both have room for their words, else one, and
 * never three. A last tile with none beside it takes the whole row, and so does each of the first `groups` tiles, which
 * stand for more than one view.
 */
export const tilePlaces = (
  count: number,
  {
    width,
    fontScale,
    groups = 0,
  }: { readonly width: number; readonly fontScale: number; readonly groups?: number },
): ReadonlyArray<TilePlace> => {
  const half = (width - tileGap) / 2;
  const columns = half >= leastPaired * fontScale ? 2 : 1;
  return Array.from({ length: count }, (_, index) => {
    const alone = index < groups || (index === count - 1 && (count - groups) % 2 === 1);
    const paired = columns === 2 && !alone;
    return { paired, beside: (paired ? half : width) >= leastBeside * fontScale };
  });
};
