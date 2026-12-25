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

/**
 * The places of `count` tiles in a menu `width` wide: two columns while both have room for their words, else one, and
 * never three. A last tile with none beside it takes the whole row.
 */
export const tilePlaces = (
  count: number,
  { width, fontScale }: { readonly width: number; readonly fontScale: number },
): ReadonlyArray<TilePlace> => {
  const half = (width - tileGap) / 2;
  const columns = half >= leastPaired * fontScale ? 2 : 1;
  return Array.from({ length: count }, (_, index) => {
    const paired = columns === 2 && !(index === count - 1 && count % 2 === 1);
    return { paired, beside: (paired ? half : width) >= leastBeside * fontScale };
  });
};
