// What the text of a `Reference` gives up when it has too little room, apart from the drawing so it can be checked
// without a screen.

/** A reference's text in two parts: `cut` ends in an ellipsis when it does not fit, and `kept` is always whole. */
export interface ReferenceText {
  readonly cut?: string | undefined;
  readonly kept?: string | undefined;
}

/** An issue by its identifier, which is never cut. */
export const issueText = (identifier: string): ReferenceText => ({ kept: identifier });

/** A pull request by its number, after its repository when there is one. Only the repository is cut. */
export const pullText = (number: number, repository?: string): ReferenceText => ({
  cut: repository,
  kept: `#${number}`,
});

export const agentText = (name: string): ReferenceText => ({ cut: `@${name}` });

/** The start of a title up to its fourth letter, spaces not counted, or all of a shorter one. */
const firstLetters = /^(?:\s*\S){1,4}/u;

/** The shortest a title may be cut to: four letters and the ellipsis. A title that short already stays whole. */
export const shortestTitle = (title: string) => {
  const start = firstLetters.exec(title)?.[0] ?? '';
  return start.length < title.length ? `${start}…` : title;
};

/** How far two measures of one text can differ, since the phone rounds each to its pixels. */
const rounding = 0.5;

/**
 * How a title shows in the `room` it is given, all in points: `whole` is the width of all of it, and `shortest` that of
 * `shortestTitle`. With less room than for the shortest, it is left out.
 */
export const titleIn = ({
  room,
  whole,
  shortest,
}: {
  readonly room: number;
  readonly whole: number;
  readonly shortest: number;
}) => {
  if (room + rounding >= whole) return 'whole';
  return room + rounding >= shortest ? 'cut' : 'left out';
};

/**
 * How far past its `room` a cut text ends, in points, or before it when negative; none for a text that is whole. `drawn`
 * is the width of the letters that show, without the ellipsis, so a gap between it and the room means the text was cut.
 * A gap of up to a point does not: Android rounds the room of a whole text up to a pixel, which is never more than that.
 */
export const endOfCut = ({
  room,
  drawn,
  ellipsis,
}: {
  readonly room: number;
  readonly drawn: number;
  readonly ellipsis: number;
}) => (drawn > 0 && room - drawn > 1 ? drawn + ellipsis - room : 0);
