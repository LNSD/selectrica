// What the app reads of Markdown: headings, paragraphs, lists, rules, code blocks, and in a line emphasis, inline code
// and links. Anything else, as a table, a quote, an image or HTML, stays the text it was written as. The blocks are
// found in one pass over the lines, and the words of a block only when it is drawn, so a long text opens fast.

import { type Reference, referenceLink, referenceOf } from './reference-address';

/** One part of a text that is drawn by itself, from top to bottom. */
export type Block =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  /** `marker` is a bullet or a number, empty where an item goes on after a break. */
  | {
      readonly kind: 'item';
      readonly marker: string;
      readonly depth: number;
      readonly text: string;
    }
  /** Shown as written, in the code face, with its lines unwrapped. */
  | { readonly kind: 'code'; readonly depth: number; readonly text: string }
  /** Shown as written, its lines kept and wrapped. */
  | { readonly kind: 'plain'; readonly text: string }
  | { readonly kind: 'rule' };

/** Words of one look, those of a link with its address as written. */
export interface Span {
  readonly text: string;
  readonly strong: boolean;
  readonly emphasis: boolean;
  readonly code: boolean;
  readonly link?: string;
  /** The reference that link is, whose label is then all of `text`. */
  readonly reference?: Reference;
}

/** What the links of a text are. One of neither kind stays as written. */
export interface LinkReading {
  readonly isLink: (address: string) => boolean;
  /** Whether a link stands for its words alone, as the mention of a person does. */
  readonly isName?: (address: string) => boolean;
  /** Whether references are told from other links. */
  readonly readsReferences?: boolean;
}

/**
 * The most one block holds. The phone lays out a text whole, so one of a megabyte would stop the app for seconds; what
 * is longer goes on in the next block.
 */
const blockLimit = { lines: 100, characters: 4000 } as const;

/** `text` in parts of at most `limit` characters, broken after a space where there is one. */
const inParts = (text: string, limit: number): ReadonlyArray<string> => {
  const parts: Array<string> = [];
  let start = 0;
  while (text.length - start > limit) {
    const space = text.slice(start, start + limit).lastIndexOf(' ');
    let end = start + (space > 0 ? space + 1 : limit);
    // Never between the two halves of one character.
    if (/[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end -= 1;
    parts.push(text.slice(start, end));
    start = end;
  }
  parts.push(text.slice(start));
  return parts;
};

/** Lines gathered into texts within `blockLimit`; a line longer than the limit goes on in the next text. */
export const linesInParts = (lines: ReadonlyArray<string>): ReadonlyArray<string> => {
  const parts: Array<string> = [];
  let part: Array<string> = [];
  let characters = 0;
  const end = () => {
    if (part.length > 0) parts.push(part.join('\n'));
    part = [];
    characters = 0;
  };
  for (const line of lines)
    for (const piece of inParts(line, blockLimit.characters)) {
      if (part.length === blockLimit.lines || characters + piece.length > blockLimit.characters)
        end();
      part.push(piece);
      characters += piece.length + 1;
    }
  end();
  return parts;
};

export const linesOf = (text: string) => text.split(/\r\n|\r|\n/);

/** How many of the lines a leading front matter block takes, its fences included; 0 with none. */
const frontMatterLines = (lines: ReadonlyArray<string>) =>
  lines[0]?.trimEnd() === '---'
    ? lines.findIndex((line, at) => at > 0 && /^---\s*$/.test(line)) + 1
    : 0;

/** A skill's content without the front matter block it may start with, which repeats its name and description. */
export const withoutFrontMatter = (text: string) => {
  const lines = linesOf(text.replace(/^\uFEFF/, ''));
  return lines.slice(frontMatterLines(lines)).join('\n');
};

const fence = /^\s*(`{3,}|~{3,})(.*)$/;
const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const rule = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const item = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
const table = /^ {0,3}\|/;
const plain = /^ {0,3}(?:>|<[A-Za-z!/?])/;

const indentOf = (line: string) => /^[ \t]*/.exec(line)?.[0].replaceAll('\t', '    ').length ?? 0;

/** A heading's words without the marks that may close it. */
const withoutClosingMarks = (text: string) => {
  const words = text.trim();
  let end = words.length;
  while (words.charAt(end - 1) === '#') end -= 1;
  return end === 0 || /\s/.test(words.charAt(end - 1)) ? words.slice(0, end).trimEnd() : words;
};

const levelOf = (marks: number) => (marks === 1 ? 1 : marks === 2 ? 2 : 3);

/** Lines that are one block as written, and where the text goes on after them. */
interface Taken {
  readonly lines: ReadonlyArray<string>;
  readonly next: number;
}

/** The lines from `at` on that `holds` accepts. */
const takeWhile = (
  lines: ReadonlyArray<string>,
  at: number,
  holds: (line: string) => boolean,
): Taken => {
  let next = at;
  while (next < lines.length && holds(lines[next] ?? '')) next += 1;
  return { lines: lines.slice(at, next), next };
};

/** The mark of the code fence that `line` opens, if it does. */
export const fenceOf = (line: string): string | undefined => {
  const [, mark, info = ''] = fence.exec(line) ?? [];
  return mark === undefined || (mark.startsWith('`') && info.includes('`')) ? undefined : mark;
};

/** Whether `line` closes the code that the fence `mark` opened. */
export const closesFence = (line: string, mark: string) => {
  const its = line.trim();
  return its.length >= mark.length && its === mark.charAt(0).repeat(its.length);
};

/** The code between the fence at `at`, if it is one, and the fence that closes it or the end. */
const fencedCode = (lines: ReadonlyArray<string>, at: number): Taken | undefined => {
  const line = lines[at] ?? '';
  const mark = fenceOf(line);
  if (mark === undefined) return undefined;
  const code = takeWhile(lines, at + 1, (its) => !closesFence(its, mark));
  const indent = indentOf(line);
  return {
    // Without the indent of the fence itself.
    lines: code.lines.map((its) =>
      its.slice(Math.min(indent, /^[ \t]*/.exec(its)?.[0].length ?? 0)),
    ),
    next: code.next + 1,
  };
};

/** The code that its indent alone marks, from `at` on, without the empty lines after it. */
const indentedCode = (lines: ReadonlyArray<string>, at: number): Taken => {
  const { lines: taken, next } = takeWhile(
    lines,
    at,
    (its) => its.trim() === '' || indentOf(its) >= 4,
  );
  const end = taken.findLastIndex((its) => its.trim() !== '') + 1;
  return { lines: taken.slice(0, end).map((its) => its.replace(/^(?: {4}| {0,3}\t)/, '')), next };
};

/** The blocks of a Markdown text. Its front matter, if any, is one shown as written. */
export const blocksOf = (text: string): ReadonlyArray<Block> => {
  // In pieces a pattern reads in no time, whatever a line holds.
  const lines = linesOf(text.replace(/^\uFEFF/, '')).flatMap((line) =>
    inParts(line, blockLimit.characters),
  );
  const blocks: Array<Block> = [];
  const matter = frontMatterLines(lines);
  const addCode = (code: ReadonlyArray<string>, depth: number) => {
    for (const part of linesInParts(code)) blocks.push({ kind: 'code', depth, text: part });
  };
  if (matter > 2) addCode(lines.slice(1, matter - 1), 0);

  // The indents of the list items that are open, the outermost first.
  let open: Array<number> = [];
  // The words gathered for the paragraph or the item that the next line may go on.
  let words: Array<string> = [];
  let marker: string | undefined;
  const flush = () => {
    if (words.length > 0 || marker !== undefined) {
      const depth = Math.max(0, open.length - 1);
      inParts(words.join(' '), blockLimit.characters).forEach((part, index) => {
        blocks.push(
          marker !== undefined || open.length > 0
            ? { kind: 'item', marker: index === 0 ? (marker ?? '') : '', depth, text: part }
            : { kind: 'paragraph', text: part },
        );
      });
    }
    words = [];
    marker = undefined;
  };
  /** Ends the items that a line at `indent` is not part of. */
  const closeTo = (indent: number) => {
    open = open.filter((at) => at < indent);
  };

  let at = matter;
  while (at < lines.length) {
    const line = lines[at] ?? '';
    if (line.trim() === '') {
      flush();
      at += 1;
      continue;
    }
    const indent = indentOf(line);
    const goesOn = words.length > 0 || marker !== undefined;

    const fenced = fencedCode(lines, at);
    if (fenced !== undefined) {
      flush();
      closeTo(indent);
      addCode(fenced.lines, open.length);
      at = fenced.next;
      continue;
    }

    const underline = /^ {0,3}(=+|-+)[ \t]*$/.exec(line)?.[1];
    if (underline !== undefined && words.length > 0 && open.length === 0) {
      for (const part of inParts(words.join(' '), blockLimit.characters))
        blocks.push({ kind: 'heading', level: underline.startsWith('=') ? 1 : 2, text: part });
      words = [];
      at += 1;
      continue;
    }
    const headed = heading.exec(line);
    if (headed !== null) {
      flush();
      open = [];
      for (const part of inParts(withoutClosingMarks(headed[2] ?? ''), blockLimit.characters))
        blocks.push({ kind: 'heading', level: levelOf(headed[1]?.length ?? 1), text: part });
      at += 1;
      continue;
    }
    if (rule.test(line)) {
      flush();
      open = [];
      blocks.push({ kind: 'rule' });
      at += 1;
      continue;
    }

    const listed = item.exec(line);
    if (listed !== null && (indent < 4 || open.length > 0)) {
      flush();
      closeTo(indent);
      open.push(indent);
      const sign = listed[2] ?? '';
      marker = /\d/.test(sign) ? sign : '•';
      if (listed[3]) words.push(listed[3].trim());
      at += 1;
      continue;
    }
    if (!goesOn) {
      closeTo(indent);
      if (open.length === 0 && indent >= 4) {
        const code = indentedCode(lines, at);
        addCode(code.lines, 0);
        at = code.next;
        continue;
      }
    }
    if (table.test(line)) {
      flush();
      open = [];
      const rows = takeWhile(lines, at, (its) => table.test(its));
      addCode(rows.lines, 0);
      at = rows.next;
      continue;
    }
    if (plain.test(line)) {
      flush();
      open = [];
      const written = takeWhile(lines, at, (its) => its.trim() !== '');
      for (const part of linesInParts(written.lines)) blocks.push({ kind: 'plain', text: part });
      at = written.next;
      continue;
    }
    words.push(line.trim());
    at += 1;
  }
  flush();
  return blocks;
};

/** A character that a backslash makes a plain one, at the start of a text. */
export const escaped = /^\\([!-/:-@[-`{-~])/;
const escapes = /\\([!-/:-@[-`{-~])/g;
/** Inline code with its marks, at the start of a text. */
export const codeSpan = /^(`+)(?!`)([\s\S]*?[^`])\1(?!`)/;
const linkSpan =
  /^\[((?:[^[\]\\]|\\.)*)\]\(\s*(?:<([^<>]*)>|([^\s()<>]*))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/;
const referenceSpan = new RegExp(`^${referenceLink.source}`);
const word = /[\p{L}\p{N}]/u;

/**
 * Where the emphasis that opens at `from` with `mark` closes, or -1. The words may not start or end with a space, and an
 * underscore inside a word, as in a file's name, marks nothing.
 */
const closing = (text: string, from: number, mark: string) => {
  const start = from + mark.length;
  if (/^\s?$/.test(text.charAt(start))) return -1;
  const inWord = mark.startsWith('_');
  if (inWord && word.test(text.charAt(from - 1))) return -1;
  for (let at = text.indexOf(mark, start + 1); at !== -1; at = text.indexOf(mark, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + mark.length);
    const isLonger = mark.length === 1 && (after === mark || before === mark);
    if (!/\s|\\/.test(before) && !isLonger && !(inWord && word.test(after))) return at;
  }
  return -1;
};

/**
 * The words of one block. `text` is within `blockLimit`, which bounds the work. What its links are, `reading` says; a link
 * that is not whole yet, as in a reply still being written, stays as written.
 */
export const spansOf = (
  text: string,
  reading: LinkReading,
  look: Omit<Span, 'text'> = { strong: false, emphasis: false, code: false },
): ReadonlyArray<Span> => {
  const spans: Array<Span> = [];
  let words = '';
  const flush = () => {
    if (words !== '') spans.push({ ...look, text: words });
    words = '';
  };
  let at = 0;
  while (at < text.length) {
    // Up to the next character that may mark something.
    const next = text.slice(at).search(/[\\`*_![]/);
    if (next !== 0) {
      words += next === -1 ? text.slice(at) : text.slice(at, at + next);
      if (next === -1) break;
      at += next;
    }
    const rest = text.slice(at);
    const literal = escaped.exec(rest);
    if (literal !== null) {
      words += literal[1];
      at += literal[0].length;
      continue;
    }
    const code = codeSpan.exec(rest);
    if (code !== null) {
      flush();
      spans.push({ ...look, code: true, text: (code[2] ?? '').replace(/^ (.*\S.*) $/, '$1') });
      at += code[0].length;
      continue;
    }
    const image = rest.startsWith('![') ? linkSpan.exec(rest.slice(1)) : null;
    if (image !== null) {
      words += `!${image[0]}`;
      at += image[0].length + 1;
      continue;
    }
    const named =
      reading.readsReferences === true && look.link === undefined ? referenceSpan.exec(rest) : null;
    const reference =
      named === null
        ? undefined
        : referenceOf((named[1] ?? '').replace(escapes, '$1'), named[2] ?? '');
    if (named !== null && reference !== undefined) {
      flush();
      spans.push({ ...look, text: reference.text, link: reference.address, reference });
      at += named[0].length;
      continue;
    }
    const link = look.link === undefined ? linkSpan.exec(rest) : null;
    if (link !== null) {
      const address = link[2] ?? link[3] ?? '';
      if (reading.isLink(address)) {
        flush();
        spans.push(...spansOf(link[1] ?? '', reading, { ...look, link: address }));
      } else if (reading.isName?.(address)) {
        flush();
        spans.push(...spansOf(link[1] ?? '', reading, look));
      } else words += link[0];
      at += link[0].length;
      continue;
    }
    const mark = /^(?:\*\*|__|\*|_)/.exec(rest)?.[0];
    const end = mark === undefined ? -1 : closing(text, at, mark);
    if (mark !== undefined && end !== -1) {
      flush();
      const inner = mark.length === 2 ? { ...look, strong: true } : { ...look, emphasis: true };
      spans.push(...spansOf(text.slice(at + mark.length, end), reading, inner));
      at = end + mark.length;
      continue;
    }
    // A run of marks that opens nothing is passed whole, so `**` is not taken for two of `*`.
    const run = mark ?? (/^`+/.exec(rest)?.[0] || rest.charAt(0));
    words += run;
    at += run.length;
  }
  flush();
  return spans;
};
