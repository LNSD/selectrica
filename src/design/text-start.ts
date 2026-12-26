/** How much of a text shows before "Show all". */
const firstLines = 3;
/** About what a line of a phone holds. */
const lineCharacters = 40;
/** How much of a longer text is given to those lines, more than they hold. */
const drawnCharacters = 1_000;

/**
 * The start of a long text and how many `lines` of it show; none for a text short enough to show whole. The start alone
 * is drawn, since a text can be too long to lay out quickly.
 */
export const startOf = (text: string, lines = firstLines) =>
  text.length > lines * lineCharacters || text.split('\n', lines + 1).length > lines
    ? { text: text.slice(0, drawnCharacters), lines }
    : undefined;
