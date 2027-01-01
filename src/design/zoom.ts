import type { Size } from './image-box';

/** How an image stands in its frame: how much larger than when it opened, and how far its middle is from the frame's. */
export interface Zoom {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

export const whole: Zoom = { scale: 1, x: 0, y: 0 };
/** How large it can be made, and by how much one press on a button changes it. */
export const zoomLimits = { most: 8, step: 2 } as const;

const within = (value: number, most: number) => Math.min(most, Math.max(-most, value));

/** `zoom` within its limits, and with no side of the image drawn into the frame while more of it is outside. */
export const kept = ({ scale: asked, x, y }: Zoom, picture: Size, frame: Size): Zoom => {
  const scale = Math.min(zoomLimits.most, Math.max(1, asked));
  const over = (its: number, room: number) => Math.max(0, (its * scale - room) / 2);
  return {
    scale,
    x: within(x, over(picture.width, frame.width)),
    y: within(y, over(picture.height, frame.height)),
  };
};

/** `zoom` made `by` times as large around `point`, measured from the middle of the frame, which stays under the finger. */
export const around = (
  { scale, x, y }: Zoom,
  by: number,
  point: { readonly x: number; readonly y: number },
): Zoom => {
  const next = Math.min(zoomLimits.most, Math.max(1, scale * by));
  const ratio = next / scale;
  return {
    scale: next,
    x: point.x - (point.x - x) * ratio,
    y: point.y - (point.y - y) * ratio,
  };
};
