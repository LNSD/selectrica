// The rules of the swipe on the workspace bar, apart from its drawing: when a drag is a swipe, and which workspace it
// shows. A step is -1 for the previous workspace, 0 for the one it started on and 1 for the next.

export type Step = -1 | 0 | 1;

/** How far a drag went, in points, from where the finger came down. */
interface Drag {
  readonly dx: number;
  readonly dy: number;
}

/** The travel that makes a drag a swipe, the same as Android's own before it scrolls. */
const slop = 8;

/** Whether a drag is a swipe: clearly sideways. Any other is left to the list, to scroll or pull. */
export const isSwipe = ({ dx, dy }: Drag) =>
  Math.abs(dx) > slop && Math.abs(dx) > 1.5 * Math.abs(dy);

/** The part of the name's width a slow swipe covers to switch when the finger lifts. */
const travel = 0.25;
/** The speed, in points per millisecond, that makes a short swipe a flick, which switches from twice the slop. */
const flick = 0.3;

const toward = (x: number): Step => (x < 0 ? 1 : x > 0 ? -1 : 0);

/** The workspace shown while the finger is down: the one that fills more of the bar. */
export const stepUnder = (dx: number, width: number): Step =>
  Math.abs(dx) > width / 2 ? toward(dx) : 0;

/** The workspace a swipe ends on: a flick decides by its direction, which may be back; a slow one by its travel. */
export const stepOnRelease = (dx: number, vx: number, width: number): Step => {
  // A finger brought back fast to where it began is no flick the other way.
  if (Math.abs(vx) > flick)
    return Math.abs(dx) > 2 * slop && toward(vx) === toward(dx) ? toward(dx) : 0;
  return Math.abs(dx) > width * travel ? toward(dx) : 0;
};

/** The entry `step` away from the one with `id`, in the list's order, wrapping at its ends. */
export const neighbour = <A extends { readonly id: string }>(
  list: ReadonlyArray<A>,
  id: string,
  step: Step,
): A | undefined => {
  const at = list.findIndex((entry) => entry.id === id);
  return at === -1 ? undefined : list[(at + step + list.length) % list.length];
};
