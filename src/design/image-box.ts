/** How wide and how high something is drawn. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The least a box takes, so that what it says of an image that is not there can be read. */
const least: Size = { width: 208, height: 132 };
/** The most of the height of the screen, and of any screen, so that the words around an image stay in sight. */
const most = { share: 0.6, height: 360 } as const;

/** `size` as large as fits in `room`, and no larger than it is. */
export const fitted = (size: Size, room: Size): Size => {
  const scale = Math.min(1, room.width / size.width, room.height / size.height);
  return { width: size.width * scale, height: size.height * scale };
};

/**
 * The box an image takes in a message, from its size alone, so that nothing moves as it loads, and how large it is drawn in
 * the middle of that. One of unknown size gets a box of 4 to 3, which it is then fitted into.
 */
export const imageBox = (
  size: Size | undefined,
  { width, screenHeight }: { readonly width: number; readonly screenHeight: number },
): { readonly box: Size; readonly drawn: Size } => {
  const room = {
    width,
    height: Math.max(least.height, Math.min(most.height, screenHeight * most.share)),
  };
  const drawn = fitted(size ?? { width: 4000, height: 3000 }, room);
  return {
    drawn,
    box: {
      width: Math.min(room.width, Math.max(least.width, drawn.width)),
      height: Math.max(least.height, drawn.height),
    },
  };
};
