import { Schema } from 'effect';
import { DraftImage, isSameImage } from './draft-image';

// What a person writes to an agent: passages of its replies, each with a note, and a message under them. The server has no
// place for a passage (adr-006), so all of it goes out as one text in Markdown: a block quote with its note under it, for
// each, then a rule and the message. `writingOf` reads that text back.

const Source = Schema.Struct({
  /** The reply it is from, and which of its blocks. */
  message: Schema.String,
  block: Schema.Number,
  /** When that was written. */
  at: Schema.optionalKey(Schema.Number),
});
export type Source = typeof Source.Type;

const Quote = Schema.Struct({
  /** Names it among those of one message. */
  id: Schema.String,
  /** The passage as the person selected it. */
  excerpt: Schema.String,
  /** Whether it keeps its spaces and lines as they are, as code does. */
  isCode: Schema.Boolean,
  /** What the person says of it. */
  note: Schema.String,
  /** Absent for one that was read back from a message. */
  source: Schema.optionalKey(Source),
});
export type Quote = typeof Quote.Type;

/** What a message field holds. */
export const Writing = Schema.Struct({
  text: Schema.String,
  quotes: Schema.Array(Quote),
  image: Schema.optionalKey(DraftImage),
  /**
   * That it was sent to go into the reply that runs, and not to wait. No part of what was written: it stays with a message
   * that went out, as the server refuses a repeat that asks for the other.
   */
  steer: Schema.optionalKey(Schema.Boolean),
});
export type Writing = typeof Writing.Type;

export const nothingWritten: Writing = { text: '', quotes: [] };

const isBlank = (text: string) => text.trim() === '';

/** A selection without the space around it, but for the indent of its first line of code. */
const passageOf = (selected: string, isCode: boolean) =>
  isCode ? selected.replace(/^(?:[^\S\n]*\n)+/, '').trimEnd() : selected.trim();

/**
 * What a person selected as a quote without a note yet, or undefined when that was space alone. It is named by its words
 * and where they are from, so that the same passage is never in a message twice.
 */
export const quoteOf = (source: Source, selected: string, isCode: boolean): Quote | undefined => {
  const excerpt = passageOf(selected, isCode);
  if (excerpt === '') return undefined;
  return { id: `${source.message} ${source.block} ${excerpt}`, excerpt, isCode, note: '', source };
};

/**
 * Whether there is something to send: words of the person, and with each quote its note. An image alone is not enough, as
 * the server refuses a message without text.
 */
export const isSendable = ({ text, quotes }: Writing) =>
  quotes.length === 0 ? !isBlank(text) : quotes.every(({ note }) => !isBlank(note));

/** What Markdown would take for a mark. An underscore inside a word is none. */
const marks = /[\\`*[\]<>~|&$]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;
/** What starts a heading, a list or a rule at the start of a line. */
const lineMark = /^(\s*(?:\d{1,9}(?=[.)])|(?=[#+=-])))/;
const escaped = (line: string) => line.replace(marks, '\\$&').replace(lineMark, '$1\\');
const unescaped = (line: string) => line.replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** Ends a line of a paragraph where it ended, which Markdown would join with the next. */
const lineEnd = '  ';

const quoteLines = ({ excerpt, isCode }: Pick<Quote, 'excerpt' | 'isCode'>) => {
  const lines = excerpt.split('\n');
  if (!isCode)
    return lines.map((line, index) => escaped(line) + (index < lines.length - 1 ? lineEnd : ''));
  const longest = Math.max(2, ...(excerpt.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return [fence, ...lines, fence];
};

/** The text that is sent. Without quotes it is what was written, to the letter. */
export const contentOf = ({ text, quotes }: Writing): string => {
  if (quotes.length === 0) return text;
  const noted = quotes.map((quote) =>
    [
      quoteLines(quote)
        .map((line) => `> ${line}`)
        .join('\n'),
      ...(isBlank(quote.note) ? [] : [quote.note.trim()]),
    ].join('\n\n'),
  );
  return [...noted, ...(isBlank(text) ? [] : ['---', text.trim()])].join('\n\n');
};

/** The passage in the lines of a block quote. */
const excerptIn = (lines: ReadonlyArray<string>): Pick<Quote, 'excerpt' | 'isCode'> => {
  const [first = ''] = lines;
  return /^`{3,}$/.test(first) && lines.length > 2 && lines.at(-1) === first
    ? { excerpt: lines.slice(1, -1).join('\n'), isCode: true }
    : { excerpt: lines.map((line) => unescaped(line.trimEnd())).join('\n'), isCode: false };
};

/**
 * What was written for `content` to be sent, its quotes named after `key`. A text that `contentOf` would not make again to
 * the letter is a message without quotes, so nothing in it is ever lost or read as something else.
 */
export const writingOf = (content: string, key: string): Writing => {
  const lines = content.split('\n');
  const isQuoted = (at: number) => lines[at]?.startsWith('> ') === true;
  const isAfterBlank = (at: number) => at === 0 || lines[at - 1] === '';
  const startsQuote = (at: number) => isQuoted(at) && isAfterBlank(at);
  const isRule = (at: number) => lines[at] === '---' && isAfterBlank(at) && lines[at + 1] === '';
  /** The first line from `at` on for which `ends` holds, or the end of the text. */
  const until = (at: number, ends: (at: number) => boolean) => {
    let end = at;
    while (end < lines.length && !ends(end)) end += 1;
    return end;
  };
  const textOf = (from: number, to: number) => lines.slice(from, to).join('\n').trim();

  const quotes: Array<Quote> = [];
  let at = 0;
  while (startsQuote(at)) {
    const noteAt = until(at, (line) => !isQuoted(line));
    const end = until(noteAt, (line) => startsQuote(line) || isRule(line));
    quotes.push({
      id: `${key} ${quotes.length}`,
      ...excerptIn(lines.slice(at, noteAt).map((line) => line.slice(2))),
      note: textOf(noteAt, end),
    });
    at = end;
  }
  const writing = { text: isRule(at) ? textOf(at + 1, lines.length) : '', quotes };
  return quotes.length > 0 && contentOf(writing) === content
    ? writing
    : { text: content, quotes: [] };
};

/**
 * Whether two send the same message. `steer` is left out on purpose: one sent again must be recognised as the first, and go
 * out as that was asked, since the server refuses its ID with the other choice.
 */
export const isSameWriting = (a: Writing, b: Writing) =>
  contentOf(a) === contentOf(b) && isSameImage(a.image, b.image);

/** An ID that is none of `taken`, for a quote that came to stand beside one of the same passage. */
const free = (id: string, taken: ReadonlySet<string>): string =>
  taken.has(id) ? free(`${id}+`, taken) : id;

/**
 * Puts what was written before in front of what is written now. A message takes one image: the one in the field stays, then
 * the first of those before.
 */
export const inFront = (before: ReadonlyArray<Writing>, now: Writing): Writing => {
  const all = [...before, now];
  const image = now.image ?? before.find((writing) => writing.image !== undefined)?.image;
  const taken = new Set<string>();
  const quotes = all
    .flatMap((writing) => writing.quotes)
    .map((quote) => {
      const id = free(quote.id, taken);
      taken.add(id);
      return id === quote.id ? quote : { ...quote, id };
    });
  return {
    text: all
      .map(({ text }) => text)
      .filter((text) => !isBlank(text))
      .join('\n'),
    quotes,
    ...(image !== undefined && { image }),
  };
};

/** What is left of a field once `sent` is taken from before it. A quote whose note was changed since stays. */
export const without = (sent: Writing, now: Writing): Writing => ({
  text:
    now.text === sent.text
      ? ''
      : !isBlank(sent.text) && now.text.startsWith(`${sent.text}\n`)
        ? now.text.slice(sent.text.length + 1)
        : now.text,
  quotes: now.quotes.filter(
    ({ id, note }) => !sent.quotes.some((quote) => quote.id === id && quote.note === note),
  ),
  ...(now.image !== undefined && !isSameImage(now.image, sent.image) && { image: now.image }),
});
