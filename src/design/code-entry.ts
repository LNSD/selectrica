// What one change of the code field's input does to the code. The input holds the digits as plain text and reports only
// its whole text after each change, so the keypress, paste or suggestion behind it is read from what changed.

/** What a change comes to: a code to hold, nothing, or a paste that held no single code. */
export type Entry =
  | { readonly kind: 'code'; readonly code: string }
  | { readonly kind: 'ignored' }
  | { readonly kind: 'not-a-code' };

const ignored: Entry = { kind: 'ignored' };

const isDigit = (text: string) => /^[0-9]$/.test(text);

/**
 * The code a pasted text holds: the whole text once its spaces and dashes are dropped, or the one run of `length` digits
 * in a longer text. None when there is no such run, or more than one.
 */
const pastedCode = (text: string, length: number): string | undefined => {
  const joined = text.replace(/[\s\p{Pd}]/gu, '');
  if (joined.length === length && /^[0-9]+$/.test(joined)) return joined;
  const runs = (text.match(/[0-9]+/g) ?? []).filter((run) => run.length === length);
  return runs.length === 1 ? runs[0] : undefined;
};

type Change =
  | { readonly kind: 'backspace' }
  | { readonly kind: 'added'; readonly text: string }
  | { readonly kind: 'replaced'; readonly text: string };

/** The caret stays at the end, so a change takes the last character off, adds to the end, or replaces everything. */
const changeFrom = (before: string, text: string): Change => {
  if (before !== '' && text === before.slice(0, -1)) return { kind: 'backspace' };
  if (text !== before && text.startsWith(before))
    return { kind: 'added', text: text.slice(before.length) };
  return { kind: 'replaced', text };
};

/**
 * Reads the input's new `text` against the `code` the field holds. `reported` is the text the input last reported: it
 * differs from the code until the input is told of a digit the field ignored or started over with, and a quick next
 * keypress still builds on it. `selected` says the whole number was selected just before, so a paste that begins with the
 * digits it replaced is not taken for one added after them. `refused` says the caller refused this code, so a digit typed
 * after a full one starts a new one.
 */
export const enter = ({
  code,
  reported,
  text,
  length,
  selected,
  refused,
}: {
  readonly code: string;
  readonly reported: string;
  readonly text: string;
  readonly length: number;
  readonly selected: boolean;
  readonly refused: boolean;
}): Entry => {
  // Against the last report first, since a quick keypress builds on it. A text that does not follow from it was built on
  // the code instead, once the input had been told of it.
  const sinceReport = changeFrom(reported, text);
  const sinceCode = changeFrom(code, text);
  const change = sinceReport.kind === 'replaced' ? sinceCode : sinceReport;

  if (change.kind === 'backspace') return { kind: 'code', code: code.slice(0, -1) };
  if (change.text === '') return { kind: 'code', code: '' };
  if ([...change.text].length > 1) {
    // The limit: a whole code put in place of a partial one it begins with, with nothing selected, reads as its last
    // digits added, and is refused. A paste arrives after the digits instead; only a system autofill replaces them.
    // A paste that begins with a digit the field just ignored reads as the rest of it added after that digit, so it is
    // read against the code as well.
    const pasted =
      pastedCode(change.text, length) ??
      (sinceCode.kind === 'added' ? pastedCode(sinceCode.text, length) : undefined) ??
      (selected ? pastedCode(text, length) : undefined);
    return pasted === undefined ? { kind: 'not-a-code' } : { kind: 'code', code: pasted };
  }
  if (!isDigit(change.text)) return ignored;
  if (change.kind === 'replaced') return { kind: 'code', code: change.text };
  if (code.length < length) return { kind: 'code', code: code + change.text };
  return refused ? { kind: 'code', code: change.text } : ignored;
};
